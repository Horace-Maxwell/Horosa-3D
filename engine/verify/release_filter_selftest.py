# -*- coding: utf-8 -*-
"""engine/release_filter.py 的自检:该剔的剔、剔不干净就报;说明文字、本机路径与不该公开的字眼。每一条都有反例。用法:python3 release_filter_selftest.py(全过退出 0)"""
import ast
import gzip
import io
import json
import os
import struct
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import release_filter as ps  # noqa: E402

FAILS = []
AT = '@horosa-' + 'private'          # 拆开写:本文件自己不带记号


def expect(name, ok):
    if not ok:
        FAILS.append(name)


def leaks(f):
    try:
        f()
    except ps.FilterLeak:
        return True
    return False


KEPT = []


def tree(files):
    KEPT.append(tempfile.TemporaryDirectory(prefix='horosa-marks-'))      # 跑完自己收走
    root = KEPT[-1].name
    for arc, text in files.items():
        path = os.path.join(root, arc)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as fh:
            fh.write(text)
    return root


def main():
    block = 'A = 1\n# %s:x\nB = 2\n# %s:end\nC = 3\n' % (AT, AT)
    expect('没有记号的原样', ps.project(b'x = 1\n') == b'x = 1\n')
    expect('整个文件私有', ps.project(('# %s-only — 说明\nx = 1\n' % AT).encode()) is None)
    expect('说明里写 PRIVATE-ONLY 的', ps.project('"""某一页的服务(PRIVATE-ONLY)。"""\n'.encode()) is None)
    expect('剪掉一段', ps.project(block.encode()) == b'A = 1\nC = 3\n')
    expect('私有段里提到 PRIVATE-ONLY 的共享文件留着', ps.project(('A = 1\n# %s:x\n# 说明(PRIVATE-ONLY)\n# %s:end\nC = 3\n' % (AT, AT)).encode()) == b'A = 1\nC = 3\n')
    expect('没有收尾要报', leaks(lambda: ps.project(('# %s:x\nB = 2\n' % AT).encode())))
    expect('只有收尾要报', leaks(lambda: ps.project(('B = 2\n# %s:end\n' % AT).encode())))

    clean = {'astropy/websrv/a.py': 'import json\nM = {"module": "websrv.b"}\n', 'astropy/websrv/b.py': 'x = 1\n', 'site/data.txt': '说明'}
    gone = ['astropy/websrv/secret.py', 'astropy/astrostudy/hidden.py']
    expect('干净的树不报', ps.audit(tree(clean), gone) == [])
    for name, extra in {
        '记号还在': {'site/data.txt': AT + ':x'},
        '私有文件还在': {'astropy/websrv/secret.py': 'x = 1\n'},
        '还在 import': {'astropy/websrv/c.py': 'from websrv.secret import x\n'},
        '还在 import(包里取模块)': {'astropy/websrv/c.py': 'from astrostudy import hidden\n'},
        '相对写法的 import': {'astropy/astrostudy/c.py': 'from .hidden import x\n'},
        '相对写法的 import(上一层)': {'astropy/astrostudy/part/c.py': 'from .. import hidden\n'},
        '包自己的 __init__': {'astropy/astrostudy/__init__.py': 'from . import hidden\n'},
        '挂载表里还写着': {'astropy/websrv/c.py': 'M = {"module": "websrv.secret"}\n'},
        '函数里才 import': {'astropy/websrv/c.py': 'def f():\n    import astrostudy.hidden as h\n'},
    }.items():
        expect('要报:' + name, bool(ps.audit(tree(dict(clean, **extra)), gone)))

    def pack(names, body=b''):
        index = json.dumps([[n, 0, 0] for n in names]).encode()
        return struct.pack('<I', len(index)) + index + body
    expect('干净的包不报', ps.audit_pack(pack(['astropy/websrv/a.pyc']), gone) == [])
    expect('要报:进了包', bool(ps.audit_pack(pack(['astropy/websrv/secret.pyc']), gone)))
    expect('要报:字节码里留着说明', bool(ps.audit_pack(pack([], b'\x00\xe7PRIVATE-ONLY\xe9'), gone)))

    files = {'Web/ok.js': 'export const a = 1;\n', 'Web/part.js': 'a\n/* %s:x */\nx\n/* %s:end */\nb\n' % (AT, AT), 'Web/all.js': '// %s-only\n' % AT,
             'Web/node_modules/x/index.js': '// %s-only\n' % AT}
    src = tree(dict(files, **{'.horosa-ref': 'x'}))
    expect('要报:源码树里还有记号', len(ps.still_marked([src])) == 2)
    expect('就地剔源码树', ps.strip_tree(src) == (1, 1) and ps.still_marked([src]) == [] and not os.path.exists(src + '/Web/all.js')
           and open(src + '/Web/part.js').read() == 'a\nb\n' and os.path.exists(src + '/Web/node_modules/x/index.js'))
    expect('别处的目录不动', leaks(lambda: ps.strip_tree(tree(files))))
    torn = tree(dict(files, **{'.horosa-ref': 'x', 'Web/z.js': '/* %s:x */\nx\n' % AT}))
    expect('有一处剪不成对就一个字也不改', leaks(lambda: ps.strip_tree(torn)) and os.path.exists(torn + '/Web/all.js'))

    # 说明文字:去掉、行号不变、别的字符串与代码一处不动
    doc = '"""一段说明\npreflight 记号\n"""\nfrom __future__ import annotations\nNOTE = """留着\n的"""\ndef f(a):\n    \'\'\'说明\'\'\'; return a\nclass 甲:\n    "一" "二"\n    x = "说明"\n    async def g(self):\n        """只有说明"""\n'
    bare = ps.drop_docs(doc.encode())
    env = {}
    exec(compile(bare, 'x', 'exec'), env)  # noqa: S102
    expect('说明文字去掉了', '一段说明' not in bare.decode() and '只有说明' not in bare.decode() and not env['f'].__doc__ and not env['甲'].__doc__)
    expect('别的字符串留着', env['NOTE'] == '留着\n的' and env['甲'].x == '说明' and env['f'](3) == 3)
    line = {n.name: n.lineno for n in ast.walk(ast.parse(doc)) if hasattr(n, 'name')}
    expect('行号不变', {n.name: n.lineno for n in ast.walk(ast.parse(bare)) if hasattr(n, 'name')} == line)
    expect('没有说明文字的原样', ps.drop_docs(b'x = 1\n') == b'x = 1\n')

    # 要公开的目录:主目录、用户名、字眼表
    words = tree({'w.txt': '# 说明\nTop Secret\nstep\\[\n\n'}) + '/w.txt'
    pat = ps.private_patterns(words, '/home/annlee', 'annlee')
    ship = {'a.js': 'const a = 1; // annleeson /home/annlees', 'engine/py.bin': 'xx' + ps.PY_OWN.decode() + 'xx'}
    expect('干净的站点不报', ps.exposed(tree(ship), pat) == [])
    for name, extra in {'主目录': 'path:"/home/annlee/x"', '用户名(大小写都算)': 'by AnnLee.', '字眼': 'a Top Secret b', '字眼(带转义的写法)': 'step[184]'}.items():
        expect('要报:' + name, len(ps.exposed(tree(dict(ship, **{'b.css': extra})), pat)) == 1)
    zipped = tree(ship)
    with open(zipped + '/c.gz', 'wb') as fh:
        fh.write(gzip.compress(b'Top Secret'))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('in.txt', 'step[1]')
    with open(zipped + '/d.zip', 'wb') as fh:
        fh.write(buf.getvalue())
    expect('压缩过的解开看', [x.split(':')[0] for x in ps.exposed(zipped, pat)] == ['c.gz', 'd.zip'])
    expect('文件名也看', len(ps.exposed(tree({'annlee.txt': 'x'}), pat)) == 1)
    expect('没有字眼表(公开源码里构建)也查主目录与用户名', len(ps.exposed(tree({'b.js': '/home/annlee/x Top Secret'}), ps.private_patterns('没有这个文件', '/home/annlee', 'annlee'))) == 1)
    # 别人拿公开源码构建:用户名是 david 这样的常见名字,城市库、署名里到处都有,只在路径里才算露了出来
    names = {'a.js': '"David Seal", St. David, david', 'licenses/david.html': 'x'}
    mac, win = '/Us' + 'ers/', 'C:\\Us' + 'ers\\'          # 拆开写:导出源码时也查这种路径
    other = ps.private_patterns('没有这个文件', mac + 'david', 'david')
    expect('没有字眼表:用户名是常见名字也构建得出来', ps.exposed(tree(names), other) == [])
    for text in (mac + 'david/x', '"/home/david"', win + 'David\\x', json.dumps(win + 'david\\x'), 'file://' + mac + 'David'):
        expect('没有字眼表也要报:' + text, len(ps.exposed(tree({'b.js': text}), other)) == 1)
    expect('没有字眼表:只是开头一样的不算', ps.exposed(tree({'b.js': mac + 'davidson/x /home/david2'}), other) == [])
    expect('有字眼表(作者自己的机器):用户名单独出现也报', len(ps.exposed(tree(names), ps.private_patterns(words, mac + 'david', 'david'))) == 2)
    expect('谁都可能叫的用户名不单独查', ps.exposed(tree({'b.js': 'node user'}), ps.private_patterns('没有这个文件', '/home/node', 'user')) == [])

    for d in KEPT:
        d.cleanup()
    for f in FAILS:
        print('没过:' + f)
    print('公开前剔除自检:%s' % ('失败 %d 处' % len(FAILS) if FAILS else '全过'))
    return 1 if FAILS else 0


if __name__ == '__main__':
    sys.exit(main())
