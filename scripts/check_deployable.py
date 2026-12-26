# -*- coding: utf-8 -*-
"""站点能不能发布:必须是「钉住的公开提交 + 已提交的补丁 + 已提交的头显版源码」一次完整构建出来、之后一个字节没动的那一份。
三处用(都只看、不推送、不联网):

  check_deployable.py --stamp <站点> --src <源码树>   build_quest.sh 最后一步:记下这一份是怎么来的(<站点>.source);有哪条不合,一并记着
  check_deployable.py <站点> [--source <那份记录>]    deploy_pages.sh 发布之前:不能发就说清为什么,exit 1
  check_deployable.py --patch                         export_public.sh 导出之前:补丁打得到钉住的提交上(导出的源码才构建得出来)

记录是 JSON:horosa 主仓提交(或 snapshot)、quest 本仓提交、version 版本号、blocked 构建当时就不能发布的缘由、files 每个文件的 sha256。
"""
import argparse
import filecmp
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'engine'))
import build_engine  # noqa: E402
import notices  # noqa: E402
import release_filter  # noqa: E402

QUEST = os.path.dirname(HERE)
UI = 'Horosa-Web/astrostudyui'
PARTS = [UI, 'Horosa-Web/astropy', 'Horosa-Web/flatlib-ctrad2', 'Horosa-Web/astrostudysrv', 'THIRD_PARTY_NOTICES.md', 'LICENSE']      # 同 horosa_src.sh
PUBLIC = re.compile(r'github\.com[/:]Horace-Maxwell/(Horosa-MacOS|Horosa-Web-App-comprehensively-improved-MacOS)(\.git)?/?$')          # 公开仓的两个名字
PATCH = 'app/host/horosa-hooks.patch'
MADE = re.compile(r'(^|/)(__pycache__|\.DS_Store)(/|$)|^\.horosa-ref$|^%s/(node_modules|dist[^/]*|src/\.umi[^/]*)(/|$)' % UI)           # 构建自己留下的


def git(repo, *args, **kw):
    r = subprocess.run(['git', '-C', repo, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=dict(os.environ, GIT_OPTIONAL_LOCKS='0'), **kw)
    return r.stdout.decode('utf-8', 'replace').rstrip() if r.returncode == 0 else None


def read(path):
    try:
        with open(path, encoding='utf-8') as fh:
            return fh.read()
    except OSError:
        return ''


def host_repo(quest):
    near = os.path.join(os.path.dirname(quest), 'Horosa-Public')
    return os.environ.get('HOROSA_REPO') or (near if os.path.exists(os.path.join(near, '.git')) else os.path.join(quest, 'build', 'horosa-repo'))


def unpack(repo, ref, paths, dest):
    """git archive → dest。成了返回 True。"""
    tar = subprocess.Popen(['git', '-C', repo, 'archive', ref, '--', *paths], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    ok = subprocess.run(['tar', '-x', '-C', dest], stdin=tar.stdout, stderr=subprocess.DEVNULL).returncode == 0
    tar.stdout.close()
    return tar.wait() == 0 and ok


def host_tree(quest, ref, dest):
    """主仓提交 + 本仓已提交的补丁,展开到 dest。返回不成的缘由(空 = 成了)。"""
    if not unpack(host_repo(quest), ref, PARTS, dest):
        return ['主仓里取不出提交 %s' % ref]
    patch = os.path.join(dest, '.patch')
    with open(patch, 'wb') as fh:
        if subprocess.run(['git', '-C', quest, 'show', 'HEAD:' + PATCH], stdout=fh, stderr=subprocess.DEVNULL).returncode:
            return ['本仓没有已提交的 ' + PATCH]
    done = subprocess.run(['git', 'apply', patch], cwd=dest, env=dict(os.environ, GIT_CEILING_DIRECTORIES=os.path.dirname(os.path.realpath(dest))), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.remove(patch)
    return ['头显版补丁打不到主仓提交 %s 上' % ref[:9]] if done.returncode else []


def files_of(root):
    return {os.path.relpath(p, root).replace(os.sep, '/'): p for p in release_filter.walk(root)}


def few(names):
    return '、'.join(sorted(names)[:5]) + (' 等 %d 个' % len(names) if len(names) > 5 else '')


def source_faults(quest, src, ref):
    """构建用的源码树,是不是正好等于「主仓提交 + 补丁 + 本仓已提交的头显版源码」。"""
    tmp = tempfile.mkdtemp(prefix='horosa-check-')
    try:
        bad = host_tree(quest, ref, tmp)
        if bad:
            return bad
        own = os.path.join(tmp, '.own')
        os.mkdir(own)
        if not unpack(quest, 'HEAD', ['app/quest', 'app/.umirc.quest.js', 'config/quest_release.json'], own):
            return ['本仓已提交的内容里没有头显版前端']
        ui = os.path.join(tmp, UI)
        shutil.move(os.path.join(own, 'app/quest'), os.path.join(ui, 'src/quest'))
        shutil.move(os.path.join(own, 'config/quest_release.json'), os.path.join(ui, 'src/quest/quest_release.json'))
        shutil.move(os.path.join(own, 'app/.umirc.quest.js'), os.path.join(ui, '.umirc.quest.js'))
        shutil.rmtree(own)
        want = files_of(tmp)
        have = {n: p for n, p in files_of(src).items() if not MADE.search(n)}
        off = set(want) ^ set(have) | {n for n in set(want) & set(have) if not filecmp.cmp(want[n], have[n], shallow=False)}
        return ['构建用的源码不是「主仓提交 + 已提交的补丁与头显版源码」:%s。主仓的文件被改过的,光重新构建没用:要留的先 make_host_patch.sh 并提交,再删掉 %s' % (few(off), src)] if off else []
    finally:
        shutil.rmtree(tmp)


def package_faults(ui, listing):
    """打进站点的依赖包,版本要与主仓的 package-lock.json 一致。只管真打进去的(listing = 前端产物的 modules.json):
    主仓升级后 node_modules 里常留着没人用的旧包,与这份站点无关。"""
    modules = os.path.join(ui, 'node_modules')
    try:
        dirs = notices.package_dirs(json.loads(read(listing))) | set(notices.ALWAYS)
        lock, have = (json.loads(read(p))['packages'] for p in (os.path.join(ui, 'package-lock.json'), os.path.join(modules, '.package-lock.json')))
    except (ValueError, KeyError, TypeError):
        return ['看不出打进站点的依赖包是哪些版本(%s、package-lock.json)' % os.path.basename(listing)]
    pick = lambda x: (x.get('version'), x.get('integrity'))  # noqa: E731
    used = {'node_modules/' + d.split('/compiled/')[0] for d in dirs}
    off = [n for n in used if n not in have or pick(have[n]) != pick(lock.get(n, {}))]
    fix = '。光重新构建没用:先到 %s 跑 npm ci(那里要停在 HOROSA_REF 的提交上)' % os.path.dirname(os.path.realpath(modules))
    return ['打进站点的依赖包与 package-lock.json 不一致:' + few(off) + fix] if off else []


def published(quest, ref):
    """这个提交在不在公开仓里:主仓检出里,某个指着公开仓的远端的分支含有它。"""
    repo = host_repo(quest)
    held = (git(repo, 'branch', '-r', '--contains', ref, '--format=%(refname:lstrip=2)') or '').split()
    remotes = [r for r in (git(repo, 'remote') or '').split() if PUBLIC.search(git(repo, 'remote', 'get-url', r) or '')]
    return any(b.startswith(r + '/') for b in held for r in remotes)


def queued(quest, ref):
    """还没推上去,但确实是公开仓自己的下一份:这个检出的远端全是公开仓,提交接在已经推上去的后面、也在本地分支上。
    只有这一种不拦:公开仓推不推不归头显版管,不等它;别处来的提交照样拦。"""
    repo = host_repo(quest)
    urls = [git(repo, 'remote', 'get-url', r) or '' for r in (git(repo, 'remote') or '').split()]
    if not urls or not all(PUBLIC.search(u) for u in urls) or not git(repo, 'branch', '--contains', ref, '--format=%(refname:lstrip=2)'):
        return False
    return any(git(repo, 'merge-base', '--is-ancestor', b, ref) is not None for b in (git(repo, 'branch', '-r', '--format=%(refname:lstrip=2)') or '').split() if '/' in b)


def quest_faults(quest):
    dirty = git(quest, 'status', '--porcelain')
    return ['本仓查不出状态'] if dirty is None else ['本仓有未提交的改动:' + few([x[3:] for x in dirty.split('\n')])] if dirty else []


def pinned(quest):
    """HOROSA_REF 钉住的提交,写成全号。文件里写短号、标签都行;分支名会挪,不算钉住,原样交回(跟谁都对不上)。"""
    ref = ''.join(read(os.path.join(quest, 'HOROSA_REF')).split())
    name = ref if re.fullmatch(r'[0-9a-f]{7,40}', ref) else 'refs/tags/' + ref
    return git(host_repo(quest), 'rev-parse', '--verify', '-q', name + '^{commit}') or ref


def pin_faults(quest, ref):
    pin = pinned(quest)
    if ref == pin:
        return []
    known = re.fullmatch(r'[0-9a-f]{40}', pin)
    return ['主仓提交是 %s,不是 HOROSA_REF 钉住的那个(%s)' % (ref[:9], pin[:9] if known else '文件里写的「%s」认不出是哪个提交,要写提交号或标签' % pin)]


def digests(site):
    return {n: build_engine.sha256(p) for n, p in files_of(site).items()}


def stamp(quest, site, src):
    """构建完:记下来历。不能发布的缘由也在这时候查(源码树、引擎包都还在手边)。"""
    key = read(os.path.join(src, '.horosa-ref')).split()
    ref = key[0] if key and re.match(r'[0-9a-f]{40}$', key[0]) else 'snapshot'
    cfg = json.loads(read(os.path.join(quest, 'config', 'quest_release.json')))
    blocked, notes = quest_faults(quest), []
    if ref == 'snapshot':
        blocked.append('主仓源码是一份快照(HOROSA_WORKTREE),不是公开提交')
    else:
        if not published(quest, ref) and queued(quest, ref):
            notes.append('主仓提交 %s 还没推到 GitHub:推上去之前,别人照公开源码构建不出这一份' % ref[:9])
        elif not published(quest, ref):
            blocked.append('主仓提交 %s 不在公开仓里(刚推上去的,先到 %s 跑 git fetch)' % (ref[:9], host_repo(quest)))
        blocked += pin_faults(quest, ref) + source_faults(quest, src, ref) + package_faults(os.path.join(src, UI), os.path.join(os.path.dirname(site), 'app', 'modules.json'))
    engine = os.path.join(site, 'engine')
    with tempfile.TemporaryDirectory(prefix='horosa-engine-') as tree:
        build_engine.lay_tree(tree, os.path.join(src, 'Horosa-Web'), cfg)
        inputs = build_engine.inputs_of(tree, cfg)
    if build_engine.flaws(engine) or json.loads(read(os.path.join(engine, 'manifest.json'))).get('inputs') != inputs:
        blocked.append('计算引擎包不是从这一份源码做的')
    return {'horosa': ref, 'quest': git(quest, 'rev-parse', 'HEAD') or '', 'version': cfg['version'], 'blocked': blocked, 'notes': notes, 'files': digests(site)}


def faults(quest, site, source):
    """发布之前:列出不能发的缘由;空 = 可以发。"""
    try:
        made = json.loads(read(source))
        ref, commit, blocked, files = made['horosa'], made['quest'], made['blocked'], made['files']
    except (ValueError, KeyError, TypeError):
        return ['没有这份站点的来历记录(上一次构建没做完,或是旧脚本构建的)']
    out = list(blocked) + quest_faults(quest)
    if ref != 'snapshot':
        out += pin_faults(quest, ref)
    if not commit or commit != git(quest, 'rev-parse', 'HEAD'):
        out.append('构建之后本仓又有了新提交')
    now = digests(site)
    off = set(files) ^ set(now) | {n for n in set(files) & set(now) if files[n] != now[n]}
    if off or not files:
        out.append('站点文件与构建完那一刻不一样:' + few(off))
    return list(dict.fromkeys(out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('site', nargs='?')
    ap.add_argument('--stamp', action='store_true')
    ap.add_argument('--patch', action='store_true')
    ap.add_argument('--src')
    ap.add_argument('--source')
    ap.add_argument('--quest', default=QUEST)
    a = ap.parse_args()
    quest = os.path.abspath(a.quest)
    if a.patch:
        with tempfile.TemporaryDirectory(prefix='horosa-check-') as tmp:
            bad = host_tree(quest, pinned(quest), tmp)
        if bad:
            sys.exit('✗ ' + ';'.join(bad))
        return
    site = os.path.abspath(a.site)
    source = a.source or site + '.source'
    if a.stamp:
        made = stamp(quest, site, os.path.abspath(a.src))
        with open(source, 'w', encoding='utf-8') as fh:
            json.dump(made, fh, ensure_ascii=False, indent=1, sort_keys=True)
        print('这一份可以发布' if not made['blocked'] else '这一份只能试用,不能发布:\n  ' + '\n  '.join(made['blocked']))
        for n in made['notes']:
            print('  提醒:' + n)
        return
    bad = faults(quest, site, source)
    if bad:
        sys.exit('✗ 这份站点不能发布:\n  ' + '\n  '.join(bad) + '\n照上面改好(该提交的先提交),不设 HOROSA_WORKTREE,重新 bash scripts/build_quest.sh')
    print('✓ 可以发布:主仓提交 %s、本仓提交 %s' % tuple(json.loads(read(source))[k][:9] for k in ('horosa', 'quest')))


if __name__ == '__main__':
    main()
