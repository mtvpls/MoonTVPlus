#!/bin/sh
# 使用 Termux 自带的 Node 头文件编译 SQLite，无需下载 Android 预编译包。
set -eu

cd "$(dirname "$0")/.."
termux_prefix=${PREFIX:-$(dirname "$(command -v node)")/..}
node_gyp="$termux_prefix/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js"

if [ ! -f "$node_gyp" ]; then
  echo "找不到 npm 自带的 node-gyp，请先在 Termux 中安装 nodejs 或 nodejs-lts。" >&2
  exit 1
fi

sqlite_dir=$(node -p 'require("path").dirname(require.resolve("better-sqlite3/package.json"))')
cd "$sqlite_dir"
CC="${CC:-clang}" CXX="${CXX:-clang++}" node "$node_gyp" rebuild \
  --release --nodedir="$termux_prefix" --jobs="${JOBS:-2}"

node -e 'const Database = require("."); const db = new Database(":memory:"); console.log("SQLite ready:", db.prepare("SELECT sqlite_version() AS version").get().version); db.close();'
