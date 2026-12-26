# -*- coding: utf-8 -*-
"""主仓里标着「不随发布走」的源码不许进头显版:引擎包、站点都是公开的。

主仓的记号有三种(MARK 是记号的头,后头跟 -only 或 :名字):
  · 整个文件不随发布走:文件里有 MARK-only;或开头几行的说明里写着 PRIVATE-ONLY(个别文件只有这个);
  · 共享文件里的一段:MARK:<名> 那一行起,到 MARK:end 那一行止,连记号一起剪掉。
从公开提交构建时本来就没有这些记号;拿主仓检出的快照跟着做时才会碰到。

引擎打包(build_engine.py)用 project() 剪、用 audit() 复查:剪漏一处、剪不成对、或留下来的文件还在引用被剔掉的模块,当场停,不出包。
前端由 webpack 从展开的源码树里打,注释一压就没了,事后查不出来 —— 所以查的是那棵树:
  python3 release_filter.py --check <目录>…    还有记号就退出 1
  python3 release_filter.py --strip <展开的源码树>    就地剔(只认 scripts/horosa_src.sh 展开的树,别处一概不动)

此外还管两样公开前要去掉的:源码里的说明文字(drop_docs),与站点里的本机路径、用户名、不该公开的字眼(exposed)。
"""
import argparse
import ast
import getpass
import gzip
import io
import json
import os
import re
import sys
import zipfile

MARK = '@horosa-' + 'private'      # 拆开写:本文件自己不带记号
ONLY, OPEN, END = MARK + '-only', MARK + ':', MARK + ':end'
HEAD_NOTE, HEAD_CHARS = 'PRIVATE-ONLY', 600
TRACES = (MARK.encode(), HEAD_NOTE.encode())


class FilterLeak(Exception):
    pass


def marked(data):
    """这份内容(字节)里还有没有不随发布走的记号。"""
    return any(t in data for t in TRACES)


def project(data, name='?'):
    """源文件内容(字节)→ 可以公开的那一份(字节);整个文件不随发布走 = None。没有记号的原样返回。"""
    if not marked(data):
        return data
    text = data.decode('utf-8')
    if ONLY in text:
        return None
    out, inside = [], False
    for line in text.splitlines(True):
        if inside:
            inside = END not in line
        elif OPEN in line:          # 落单的收尾也当开头:宁可多剪;后头没有收尾就报
            inside = True
        else:
            out.append(line)
    if inside:
        raise FilterLeak('%s:不随发布走的一段没有收尾' % name)
    text = ''.join(out)
    if HEAD_NOTE in text[:HEAD_CHARS]:      # 剪完再看:共享文件里不随发布走的那段也会提到这个词
        return None
    return text.encode('utf-8')


def _docs(tree):
    """各处说明文字(docstring)的语句:模块、类、函数里头一条、光是一个字符串的。"""
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body:
            first = node.body[0]
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                yield first


def drop_docs(data, name='?'):
    """一份 .py(字节)去掉说明文字:运行时用不着,里头有写给开发看的过程记号,还白占下载与内存。
    换成空字符串,行号不变;换完再对一遍语法树,除了说明文字一处都不许不同。"""
    old = ast.parse(data)
    spans = sorted(((d.value.lineno, d.value.col_offset, d.value.end_lineno, d.value.end_col_offset) for d in _docs(old) if d.value.value), reverse=True)
    if not spans:
        return data
    lines = data.split(b'\n')
    for top, left, end, right in spans:
        lines[top - 1:end] = [lines[top - 1][:left] + b"''" + lines[end - 1][right:]] + [b''] * (end - top)
    out = b'\n'.join(lines)
    new = ast.parse(out)
    for tree in (old, new):
        for d in _docs(tree):
            d.value.value, d.value.kind = '', None
    if ast.dump(old) != ast.dump(new):
        raise FilterLeak('%s:去说明文字时动到了别的' % name)
    return out


def module_names(arc):
    """包内路径 → 它可能被怎么引用:astropy/websrv/x.py → websrv.x"""
    parts = arc[:-3].split('/')
    if parts[-1] == '__init__':
        parts.pop()
    return '.'.join(parts[1:])


def _refers(tree, arc):
    """一份源码里引用到的模块名:import 语句(连同 from . 的相对写法),和写成字符串的(惰性挂载表)。"""
    here = module_names(arc).split('.')
    if not arc.endswith('/__init__.py'):
        here = here[:-1]
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                yield a.name
        elif isinstance(node, ast.ImportFrom):
            up = here[:len(here) - node.level + 1] if node.level else []
            name = '.'.join(up + ([node.module] if node.module else []))
            yield name
            for a in node.names:
                yield '%s.%s' % (name, a.name)
        elif isinstance(node, ast.Constant) and isinstance(node.value, str) and re.fullmatch(r'\w+(\.\w+)+', node.value):
            yield node.value


def audit(root, removed):
    """root = 待打包的文件树,removed = 被剔掉的包内路径。返回问题清单(空 = 干净)。"""
    bad = []
    gone = {module_names(a) for a in removed if a.endswith('.py')}
    for a in removed:
        if os.path.exists(os.path.join(root, a)):
            bad.append('%s:标了不随发布走却还在' % a)
    for cur, _, names in os.walk(root):
        for n in sorted(names):
            path = os.path.join(cur, n)
            arc = os.path.relpath(path, root).replace(os.sep, '/')
            with open(path, 'rb') as fh:
                data = fh.read()
            if marked(data):
                bad.append('%s:还带着不随发布走的记号' % arc)
            if n.endswith('.py') and gone:
                bad += ['%s:还在引用被剔掉的 %s' % (arc, m) for m in sorted(set(_refers(ast.parse(data), arc)) & gone)]
    return bad


def audit_pack(pack, removed):
    """打好的包(解开 gzip 之后的字节):名单里没有被剔掉的文件,内容里也没有记号(字节码里注释没了,说明文字还在)。"""
    size = int.from_bytes(pack[:4], 'little')
    names = {row[0] for row in json.loads(pack[4:4 + size])}
    bad = ['%s:进了包' % a for a in removed if a in names or a + 'c' in names]
    return bad + (['包里还有不随发布走的记号'] if marked(pack) else [])


def walk(root):
    for cur, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in ('node_modules', '__pycache__', '.git') and not os.path.islink(os.path.join(cur, d)))
        for n in sorted(names):
            path = os.path.join(cur, n)
            if not os.path.islink(path):
                yield path


def still_marked(roots):
    out = []
    for path in (p for r in roots for p in walk(r)):
        with open(path, 'rb') as fh:
            if marked(fh.read()):
                out.append(path)
    return out


WORDS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'scripts', 'private_words.txt')
PY_OWN = b'anti' + b'gravity'       # Python 标准库里真有叫这个名字的模块;运行时与内存快照里带着它,不算
ANYONE = {'root', 'user', 'users', 'home', 'admin', 'node', 'build', 'runner', 'ubuntu', 'vagrant', 'docker', 'dev', 'test', 'horosa'}


def private_patterns(words=WORDS, home=None, account=None):
    """公开的东西里不许出现的:本机主目录、用户名(连同谁都可能叫的不算),与字眼表。
    有字眼表的是作者自己的机器:用户名单独出现也算。公开源码里没有那份表,别人构建时用户名常是 john、david 这样的名字,
    城市库、署名、许可文字里到处都有,就只查带着它的路径。"""
    home = home or os.path.expanduser('~')
    before = r'(?<![0-9A-Za-z_])' if os.path.isfile(words) else r'(?i:(?:/|\\{1,2})(?:Users|home)(?:/|\\{1,2}))'
    pats = [re.escape(home) + r'(?![\w-])'] if home.count('/') > 1 else []
    for name in sorted({account or getpass.getuser(), os.path.basename(home)}):
        if len(name) > 2 and name.lower() not in ANYONE:
            pats.append(before + r'(?i:%s)(?![0-9A-Za-z_])' % re.escape(name))
    if os.path.isfile(words):
        with open(words, encoding='utf-8') as fh:
            pats += [ln.strip() for ln in fh if ln.strip() and not ln.startswith('#')]
    return re.compile('|'.join('(?:%s)' % p for p in pats).encode('utf-8')) if pats else None


def exposed(root, pattern=None):
    """要公开的目录里哪些文件带着本机路径、用户名或不该公开的字眼(压缩过的解开看)。返回「文件:那一处的前后文」。"""
    pattern = pattern or private_patterns()
    out = []

    def look(name, data):
        for m in pattern.finditer(data):
            if m.group() == PY_OWN and name.startswith('engine/'):
                continue
            out.append('%s:%s' % (name, data[max(0, m.start() - 30):m.end() + 30].decode('utf-8', 'replace').replace('\n', ' ')))
            return
    for path in walk(root) if pattern else ():
        rel = os.path.relpath(path, root).replace(os.sep, '/')
        with open(path, 'rb') as fh:
            data = fh.read()
        look(rel, rel.encode('utf-8'))
        look(rel, data)
        if data[:2] == b'\x1f\x8b':
            look(rel, gzip.decompress(data))
        elif data[:4] == b'PK\x03\x04':
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for n in z.namelist():
                    look(rel, z.read(n))
    return out


def strip_tree(root):
    """把展开的源码树就地变成可以公开的样子。返回(删掉的文件数,剪过的文件数)。先全部算好再动手:有一处剪不成对就一个字也不改。"""
    if not os.path.isfile(os.path.join(root, '.horosa-ref')):
        raise FilterLeak('%s 不是 scripts/horosa_src.sh 展开的树,不动它' % root)
    plan = []
    for path in walk(root):
        with open(path, 'rb') as fh:
            data = fh.read()
        if marked(data):
            plan.append((path, project(data, path)))
    for path, body in plan:
        if body is None:
            os.remove(path)
        else:
            with open(path, 'wb') as fh:
                fh.write(body)
    return sum(b is None for _, b in plan), sum(b is not None for _, b in plan)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', nargs='+', metavar='目录')
    ap.add_argument('--strip', metavar='展开的源码树')
    a = ap.parse_args()
    if a.strip:
        try:
            print('剔掉不随发布走的文件 %d 个,剪过 %d 个' % strip_tree(os.path.realpath(a.strip)))
        except FilterLeak as e:
            sys.exit(str(e))
    bad = still_marked(a.check or [])
    for b in bad[:20]:
        print('还带着不随发布走的记号:' + b)
    if a.check:
        print('不随发布走的记号:%d 个文件' % len(bad))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
