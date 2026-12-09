/* Glue between JavaScript and libpari for the Diophantine Analyzer (affinemess.com). GPL v2 or later, like PARI. */
#include <pari/pari.h>
#include <emscripten/emscripten.h>
EMSCRIPTEN_KEEPALIVE void am_init(long rsize) { gp_embedded_init(rsize, 0); }
/* resize the PARI stack between evaluations (default(parisize, ...) inside an evaluation ends the program) */
EMSCRIPTEN_KEEPALIVE void am_setsize(long rsize) { paristack_setsize(rsize, 0); }
EMSCRIPTEN_KEEPALIVE char *am_eval(const char *s) { return gp_embedded(s); }
