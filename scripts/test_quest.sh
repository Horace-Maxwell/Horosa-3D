#!/bin/bash
# 头显版测试:在「主仓钉住的提交 + 头显版叠层」的构建树里跑 jest。
#   缺省:头显版自己的测试(src/quest)+ 头显版用到的共享模块(天文馆 / 3D 星盘 / 主限天球 / 本地计算通道 / 主限构参)。
#   传参则原样交给 umi-test(位置参数选文件,路径相对 astrostudyui),例如:bash scripts/test_quest.sh src/quest/__tests__/javaWire.test.js
# 主仓源码取哪份同 build_quest.sh(见 scripts/horosa_src.sh)。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$(bash "$HERE/horosa_src.sh")
cd "$SRC/Horosa-Web/astrostudyui"
if [ $# -eq 0 ]; then
  set -- src/quest src/components/planetarium src/components/astro3d src/components/direction \
    src/utils/__tests__/localCompute.test.js
fi
NODE_OPTIONS=--openssl-legacy-provider npx umi-test "$@"
