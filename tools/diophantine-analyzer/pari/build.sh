#!/bin/bash
# Builds pari.js and pari.wasm.gz: PARI/GP 2.15.2 with GMP 6.2.1, compiled to WebAssembly with Emscripten 4.0.10.
# This is the build that made the files in this folder (2026-12-09). It needs the two source trees and emcc:
#   PARI_SRC  unpacked pari-2.15.2  (https://pari.math.u-bordeaux.fr/pub/pari/unix/pari-2.15.2.tar.gz;
#             the PARI group's stable source, GPL v2 or later)
#   GMP_SRC   unpacked gmp-6.2.1    (https://gmplib.org/download/gmp/gmp-6.2.1.tar.xz; LGPL v3 or GPL v2)
# Usage: PARI_SRC=... GMP_SRC=... ./build.sh        (run from this folder; about 10 minutes)
set -e
here=$(cd "$(dirname "$0")" && pwd); work=${WORK:-/tmp/pari-wasm-build}; mkdir -p "$work"
# 1. GMP, C only (no assembly), static
cp -r "$GMP_SRC" "$work/gmp"; cd "$work/gmp"
emconfigure ./configure --host=none --disable-assembly --disable-shared --prefix="$work/gmp-inst" CFLAGS="-O3"
emmake make -j4 libgmp.la
mkdir -p "$work/gmp-inst/lib" "$work/gmp-inst/include"; cp .libs/libgmp.a "$work/gmp-inst/lib/"; cp gmp.h "$work/gmp-inst/include/"
# 2. libpari, 32-bit, GMP kernel, no graphics, no readline
cp -r "$PARI_SRC" "$work/pari"; cd "$work/pari"
CC=emcc emconfigure ./Configure --host=wasm32-emscripten --graphic=none --without-readline --with-gmp="$work/gmp-inst" --prefix="$work/pari-inst" --static
cd Oemscripten-wasm32
# Emscripten has no mmap(MAP_FIXED), which PARI's growable stack needs: use the malloc-ed stack instead
sed -i 's/^#define HAS_MMAP$/\/* HAS_MMAP off: emscripten has no MAP_FIXED; the PARI stack is malloc-ed *\//' paricfg.h
emmake make -j4 lib-sta; emranlib libpari.a
mkdir -p "$work/inc/pari"; cp ../src/headers/*.h paricfg.h mpinl.h parimt.h "$work/inc/pari/"
# 3. link with the three entry points in glue.c
cd "$work"
emcc -O3 -I inc -I gmp-inst/include "$here/glue.c" pari/Oemscripten-wasm32/libpari.a gmp-inst/lib/libgmp.a -o pari.js \
  -sMODULARIZE=1 -sEXPORT_NAME=createPari -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 \
  -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=8388608 -sEXPORTED_RUNTIME_METHODS=ccall,cwrap,UTF8ToString \
  -sEXPORTED_FUNCTIONS=_am_init,_am_setsize,_am_eval,_malloc,_free
cp pari.js "$here/pari.js"; gzip -9 -n -c pari.wasm > "$here/pari.wasm.gz"
ls -la "$here/pari.js" "$here/pari.wasm.gz"
