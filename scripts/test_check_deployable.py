# -*- coding: utf-8 -*-
"""check_deployable.py 与用着它的三个脚本的单测:每一种不该发布的站点都要拦下来,该发布的那一份放行。
全在临时目录里搭:假的主仓、假的头显版仓、假的站点;git push / gh 换成只记一笔的替身,什么都不会真的推出去。
用法:python3 scripts/test_check_deployable.py(只用标准库与 git,十来秒)"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import check_deployable as chk  # noqa: E402

UI = chk.UI
CFG = json.loads(chk.read(os.path.join(chk.QUEST, 'config', 'quest_release.json')))
PATCH = '''diff --git a/%s/src/a.js b/%s/src/a.js
--- a/%s/src/a.js
+++ b/%s/src/a.js
@@ -1 +1 @@
-export const a = 1;
+export const a = 2;
''' % ((UI,) * 4)
SHIM = '''#!/bin/bash
for a in "$@"; do if [ "$a" = push ]; then echo "$@" >> "$PUSHED"; exit 0; fi; done
exec %s "$@"
''' % shutil.which('git')


def put(root, rel, text='x'):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(text)


def git(repo, *args):
    return subprocess.run(['git', '-C', repo, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', *args],
                          check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.decode().strip()


def commit(repo):
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'x')
    return git(repo, 'rev-parse', 'HEAD')


class Deployable(unittest.TestCase):
    def setUp(self):
        self.tmp = os.path.realpath(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.host, self.quest, self.bin = (os.path.join(self.tmp, d) for d in ('Horosa-Public', 'quest', 'bin'))
        lock = self.lock()
        # 主仓:一个已经发布出去的提交
        for rel, text in ((UI + '/src/a.js', 'export const a = 1;\n'), (UI + '/package-lock.json', lock), (UI + '/.gitignore', 'node_modules\n'), ('Horosa-Web/astropy/websrv/a.py', 'X = 1\n'),
                          ('Horosa-Web/flatlib-ctrad2/b.py', 'Y = 1\n'), ('Horosa-Web/astrostudysrv/c.java', 'c'), ('LICENSE', 'AGPL'), ('THIRD_PARTY_NOTICES.md', '# n'), ('not-used.txt', 'x')):
            put(self.host, rel, text)
        for f in CFG['dataFiles']:
            put(self.host, 'Horosa-Web/' + f)
        for f in CFG['ephemerisFiles']:
            put(self.host, 'Horosa-Web/%s/%s' % (chk.build_engine.SWE_DIR, f))
        git(self.tmp, 'init', '-q', self.host)
        self.ref = commit(self.host)
        git(self.host, 'remote', 'add', 'origin', 'https://github.com/Horace-Maxwell/Horosa-MacOS.git')
        git(self.host, 'update-ref', 'refs/remotes/origin/main', self.ref)
        put(self.host, UI + '/node_modules/.package-lock.json', lock)
        # 头显版仓:真的展开源码、核对、发站三个脚本
        for rel, text in (('HOROSA_REF', self.ref + '\n'), (chk.PATCH, PATCH), ('app/quest/QuestApp.js', 'app'), ('app/.umirc.quest.js', 'cfg'), ('.gitignore', '/build/\n/twa/\n__pycache__/\n')):
            put(self.quest, rel, text)
        for rel in ('config/quest_release.json', 'scripts/horosa_src.sh', 'scripts/check_deployable.py', 'scripts/notices.py', 'scripts/deploy_pages.sh', 'scripts/export_public.sh', 'scripts/package_store.sh'):
            os.makedirs(os.path.dirname(os.path.join(self.quest, rel)), exist_ok=True)
            if os.path.isfile(os.path.join(chk.QUEST, rel)):              # 导出脚本不随公开源码走
                shutil.copy(os.path.join(chk.QUEST, rel), os.path.join(self.quest, rel))
        put(self.quest, 'scripts/private_words.txt', '# 说明\nnot-for-public\n')
        shutil.copytree(os.path.join(chk.QUEST, 'engine'), os.path.join(self.quest, 'engine'), ignore=shutil.ignore_patterns('__pycache__'))
        git(self.tmp, 'init', '-q', self.quest)
        commit(self.quest)
        put(self.bin, 'git', SHIM)
        put(self.bin, 'gh', '#!/bin/bash\necho 1\n')
        put(self.bin, 'curl', '#!/bin/bash\nexit 7\n')
        for n in os.listdir(self.bin):
            os.chmod(os.path.join(self.bin, n), 0o755)
        self.pushed = os.path.join(self.tmp, 'pushed')
        self.site = os.path.join(self.quest, 'build/site')
        self.src = self.expand()
        self.make()

    def lock(self, **more):
        """package-lock.json 或装着的那一份;more = 另外的包或改过的版本。"""
        rows = {'p': '1.0.0', '@umijs/deps': '3.0.0', 'tool': '1.0.0', **more}
        return json.dumps({'packages': {'node_modules/' + n: {'version': v, 'integrity': 'i' + v} for n, v in rows.items() if v}})

    def run_(self, *cmd, **env):
        keep = {k: v for k, v in os.environ.items() if not k.startswith('HOROSA')}
        r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=dict(keep, PATH=self.bin + os.pathsep + keep['PATH'], PUSHED=self.pushed, PYTHONDONTWRITEBYTECODE='1', **env))
        return r.returncode, r.stdout.decode(), r.stderr.decode()

    def script(self, name, *args, **env):
        return self.run_('bash', os.path.join(self.quest, 'scripts', name), *args, **env)

    def expand(self, **env):
        code, out, err = self.script('horosa_src.sh', **env)
        self.assertEqual(code, 0, err)
        return out.strip()

    def make(self, **env):
        """一次「构建」:前端与组装换成几个假文件,引擎包的 inputs 与来历记录是真算的。"""
        shutil.rmtree(self.site, ignore_errors=True)
        for rel in ('index.html', 'manifest.webmanifest', 'sw.js', 'umi.1.js'):
            put(self.site, rel, rel)
        put(self.site, 'engine/worker.mjs', 'w')
        put(self.quest, 'build/app/modules.json', json.dumps(['src/a.js', 'node_modules/p/index.js']))
        with tempfile.TemporaryDirectory() as tree:
            chk.build_engine.lay_tree(tree, os.path.join(self.src, 'Horosa-Web'), CFG)
            inputs = chk.build_engine.inputs_of(tree, CFG)
        put(self.site, 'engine/manifest.json', json.dumps({'inputs': inputs, 'files': {'worker.mjs': {'sha256': chk.build_engine.sha256(os.path.join(self.site, 'engine/worker.mjs'))}}}))
        self.stamp(**env)

    def stamp(self, **env):
        code, out, err = self.run_(sys.executable, os.path.join(self.quest, 'scripts/check_deployable.py'), '--stamp', self.site, '--src', self.src, **env)
        self.assertEqual(code, 0, err)
        return out

    def deploy(self):
        code, out, err = self.script('deploy_pages.sh', 'nobody/nothing')
        return code, out + err, chk.read(self.pushed)

    def refuses(self, words):
        code, said, pushed = self.deploy()
        self.assertEqual((code, pushed), (2, ''), said)
        self.assertIn(words, said)

    def test_clean_release_passes(self):
        code, said, pushed = self.deploy()
        self.assertEqual(code, 0, said)
        self.assertIn('push -q -f https://github.com/nobody/nothing.git gh-pages', pushed)

    def test_site_and_stamp_must_belong_together(self):
        put(self.site, 'umi.1.js', 'half built')
        self.refuses('umi.1.js')
        self.make()
        os.remove(os.path.join(self.site, 'sw.js'))
        self.refuses('sw.js')
        self.make()
        put(self.site, 'debug.js')
        self.refuses('debug.js')
        self.make()
        os.remove(self.site + '.source')                 # 构建一开始就作废旧记录;中途停下就没有新的
        self.refuses('没有这份站点的来历记录')
        put(self.quest, 'build/site.source', 'ref %s\n' % self.ref)
        self.refuses('没有这份站点的来历记录')

    def test_snapshot(self):
        put(self.host, '.taken', 'now')
        self.src = self.expand(HOROSA_WORKTREE=self.host, HOROSA_SRC_DIR=os.path.join(self.quest, 'build/next'))
        self.make()
        self.refuses('快照')

    def test_other_or_unpublished_commit(self):
        put(self.host, 'Horosa-Web/astropy/websrv/a.py', 'X = 2\n')
        ref = commit(self.host)
        self.src = self.expand(HOROSA_REF=ref)
        self.make()
        self.refuses('不是 HOROSA_REF 钉住的那个')
        put(self.quest, 'HOROSA_REF', ref)
        commit(self.quest)
        self.make()
        code, said, pushed = self.deploy()                   # 公开仓自己的下一份,只是还没推:不等它,记一句提醒
        self.assertEqual(code, 0, said)
        self.assertIn('还没推到 GitHub', json.loads(chk.read(self.site + '.source'))['notes'][0])
        os.remove(self.pushed)
        git(self.host, 'remote', 'add', 'inner', 'https://example.test/Horosa-MacOS.git')      # 别的远端上有,不算
        git(self.host, 'update-ref', 'refs/remotes/inner/main', ref)
        self.make()
        self.refuses('不在公开仓里')
        git(self.host, 'update-ref', 'refs/remotes/origin/main', ref)
        self.make()
        self.assertEqual(self.deploy()[0], 0)
        self.assertEqual(json.loads(chk.read(self.site + '.source'))['notes'], [])

    def test_commit_from_elsewhere(self):
        git(self.host, 'checkout', '-q', '--orphan', 'stray')          # 不接在公开历史后面的提交:远端全是公开仓也不算
        put(self.host, 'Horosa-Web/astropy/websrv/a.py', 'X = 3\n')
        ref = commit(self.host)
        put(self.quest, 'HOROSA_REF', ref)
        commit(self.quest)
        self.src = self.expand(HOROSA_REF=ref)
        self.make()
        self.refuses('不在公开仓里')

    def test_quest_changes(self):
        put(self.quest, 'app/quest/QuestApp.js', 'edited')
        self.refuses('未提交的改动')                                  # 构建以后才改
        self.expand()
        self.make()
        git(self.quest, 'checkout', '-q', '--', '.')                  # 带着改动构建,发布前又退回去
        self.refuses('app/quest/QuestApp.js')
        self.expand()
        put(self.quest, 'app/quest/QuestApp.js', 'edited')
        self.expand()
        git(self.quest, 'checkout', '-q', '--', '.')                  # 构建中途改过又退回去:查叠进去的那一份
        self.make()
        self.refuses('src/quest/QuestApp.js')
        self.expand()
        self.make()
        put(self.quest, 'README.md', 'more')
        commit(self.quest)
        self.refuses('又有了新提交')

    def test_host_tree_edits(self):
        gone = 'Horosa-Web/astrostudysrv/c.java'
        for rel in ('Horosa-Web/astropy/websrv/a.py', UI + '/src/new.js', gone):
            path = os.path.join(self.src, rel)
            old = chk.read(path)
            if rel == gone:
                os.remove(path)
            else:
                put(self.src, rel, 'X = 9\n')
            self.assertEqual(self.expand(), self.src)                 # 展开脚本认不出来,照样沿用
            self.make()
            self.refuses(rel)
            if old:
                put(self.src, rel, old)
            else:
                os.remove(path)
        put(self.src, UI + '/src/.umi-production/umi.js')             # 构建自己留下的不算
        put(self.src, 'Horosa-Web/astropy/__pycache__/a.pyc')
        self.make()
        self.assertEqual(self.deploy()[0], 0)

    def test_patch_must_fit(self):
        put(self.quest, chk.PATCH, PATCH.replace('-export const a = 1;', '-export const a = 7;'))
        commit(self.quest)
        self.make()
        self.refuses('补丁打不到')
        if not os.path.isfile(os.path.join(self.quest, 'scripts/export_public.sh')):
            return
        dest = os.path.join(self.tmp, 'dest')
        git(self.tmp, 'init', '-q', dest)
        code, _, err = self.script('export_public.sh', dest)
        self.assertEqual((code, os.listdir(dest)), (2, ['.git']))
        self.assertIn('补丁打不到', err)
        put(self.quest, chk.PATCH, PATCH)
        commit(self.quest)
        code, _, err = self.script('export_public.sh', dest)
        self.assertEqual(code, 0, err)
        self.assertTrue(os.path.isfile(os.path.join(dest, 'app/quest/QuestApp.js')))
        for gone in ('export_public.sh', 'private_words.txt'):
            self.assertFalse(os.path.exists(os.path.join(dest, 'scripts', gone)), gone)
        put(self.quest, 'app/quest/QuestApp.js', 'not-for-public')
        commit(self.quest)
        self.assertEqual(self.script('export_public.sh', dest)[0], 1)

    def test_engine_from_other_source(self):
        manifest = json.loads(chk.read(os.path.join(self.site, 'engine/manifest.json')))
        put(self.site, 'engine/manifest.json', json.dumps(dict(manifest, inputs='0')))
        self.stamp()
        self.refuses('计算引擎包')
        self.make()
        put(self.site, 'engine/worker.mjs', 'patched')
        self.stamp()
        self.refuses('计算引擎包')

    def test_packages_follow_the_lock(self):
        have, listing = UI + '/node_modules/.package-lock.json', os.path.join(self.quest, 'build/app/modules.json')
        for off, name in (({'p': '2.0.0'}, 'node_modules/p'), ({'p': None}, 'node_modules/p'), ({'@umijs/deps': '4.0.0'}, 'node_modules/@umijs/deps')):
            put(self.host, have, self.lock(**off))
            self.assertIn(name, ''.join(chk.package_faults(os.path.join(self.src, UI), listing)))
        self.stamp()
        self.refuses('先到 %s 跑 npm ci' % os.path.join(self.host, UI))         # 重新构建不顶用的,要说清该做什么
        self.assertIn('modules.json', ''.join(chk.package_faults(os.path.join(self.src, UI), listing + '.gone')))
        put(self.host, have, self.lock(old='7.0.0', tool='2.0.0'))              # 主仓升级后留下的旧包、没打进站点的工具:不碍事
        self.stamp()
        self.assertEqual(self.deploy()[0], 0)

    def test_ref_may_be_short_or_a_tag(self):
        git(self.host, 'tag', 'v1')
        git(self.host, 'branch', 'steady')
        for ref, code in ((self.ref[:12], 0), ('v1', 0), ('steady', 2)):         # 分支名会挪,不算钉住
            put(self.quest, 'HOROSA_REF', ref + '\n')
            commit(self.quest)
            self.assertEqual(self.expand(), self.src)
            built = self.stamp()
            got, said, _ = self.deploy()
            self.assertEqual(got, code, said)
            self.assertIn('不能发布' if code else '这一份可以发布', built)      # 构建当时就说准,不等到发的时候
        self.assertIn('steady', said)

    def test_store_version(self):
        put(self.quest, 'twa/twa-manifest.json', json.dumps({'appVersionName': '9.9.9'}))
        code, out, _ = self.script('package_store.sh', 'https://site.test/3d/')
        self.assertEqual(code, 1)
        self.assertIn('✗ 版本号对不上:应用里写的是 %s,打包工程 twa/twa-manifest.json 是 9.9.9' % CFG['version'], out)
        put(self.quest, 'twa/twa-manifest.json', json.dumps({'appVersionName': CFG['version']}))
        self.assertIn('✓ 版本号:' + CFG['version'], self.script('package_store.sh', 'https://site.test/3d/')[1])


if __name__ == '__main__':
    unittest.main()
