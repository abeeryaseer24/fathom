// Runs the whole board design and compares every pixel that leaves the VGA connector with the simulator's picture.
#include "Vsoc.h"
#include "Vsoc___024root.h"
#include "verilated.h"
#include <cstdio>
#include <cstdlib>
#include <vector>
double sc_time_stamp() { return 0; }
static Vsoc* t;
static int hs_len, hs_seen, bad_sync;
static void pixel() { t->clk25 = 0; t->eval(); t->clk25 = 1; t->eval(); }
static void send(int code, bool spoil = false) { // one PS/2 frame, 80 us per bit
    int bits = code << 1 | (__builtin_parity(code) ? 0 : 1) << 9 | 1 << 10;
    if (spoil) bits ^= 1 << 9;
    for (int i = 0; i < 11; i++) { t->ps2_data = bits >> i & 1; for (int k = 0; k < 1000; k++) pixel(); t->ps2_clk = 0; for (int k = 0; k < 1000; k++) pixel(); t->ps2_clk = 1; }
    for (int k = 0; k < 2000; k++) pixel();
}
int main(int argc, char** argv) {
    int frames = atoi(argv[2]);
    FILE* f = fopen(argv[1], "rb");
    std::vector<unsigned char> want(320 * 240 * 3);
    t = new Vsoc; t->rst_n = 0; t->ps2_clk = t->ps2_data = 1; t->clk25 = 0;
    for (int i = 0; i < 20; i++) pixel();
    t->rst_n = 1;
    // Until the program first flips pages it draws on the visible one, so the beam can catch a half-finished picture.
    long wrong = 0, total = 0, early = 0; int lit = 0; bool flipped = false;
    for (int fr = 0; fr <= frames; fr++) {
        std::vector<unsigned> got; got.reserve(307200);
        flipped |= t->rootp->soc__DOT__shown;
        // one frame is from one falling vsync to the next
        bool was = t->vsync; 
        while (true) {
            pixel();
            if (t->active) got.push_back(t->rgb);
            if (!t->hsync) hs_len++; else if (hs_len) { hs_seen++; if (hs_len != 96) bad_sync++; hs_len = 0; }
            if (was && !t->vsync && got.size()) break;
            was = t->vsync;
        }
        if (fread(want.data(), 1, want.size(), f) != want.size()) { printf("missing reference frame\n"); return 1; }
        if (got.size() != 307200) { printf("frame %d has %zu pixels, not 307200\n", fr, got.size()); return 1; }
        long w = 0;
        for (int y = 0; y < 480; y++) for (int x = 0; x < 640; x++) {
            unsigned char* p = &want[(y / 2 * 320 + x / 2) * 3];
            unsigned e = p[0] << 16 | p[1] << 8 | p[2];
            if (got[y * 640 + x] != e) { if (!w && flipped) printf("frame %d at %d,%d: %06x, expected %06x\n", fr, x, y, got[y * 640 + x], e); w++; }
            if (e) lit++;
        }
        if (flipped) { wrong += w; total += 307200; } else early++;
    }
    printf("screen: %ld pixels compared over %ld frames after the first page flip (%ld frames before it), %ld wrong, %d of them not black; %d line syncs, %d of the wrong length\n", total, frames + 1 - early, early, wrong, lit, hs_seen, bad_sync);
    auto* r = t->rootp; int fail = 0;
    #define CHECK(what, a, b) do { if ((a) != (b)) { printf("keyboard: %s gave %d, expected %d\n", what, (int)(a), (int)(b)); fail++; } } while (0)
    send(0xe0); send(0x6b); CHECK("left down", r->soc__DOT__buttons, 1);
    send(0x29); CHECK("space down too", r->soc__DOT__buttons, 17); CHECK("space typed", r->soc__DOT__key_code, 32);
    send(0xe0); send(0xf0); send(0x6b); CHECK("left up", r->soc__DOT__buttons, 16);
    send(0xf0); send(0x29); CHECK("space up", r->soc__DOT__buttons, 0);
    send(0x1c); CHECK("a typed", r->soc__DOT__key_code, 'a');
    send(0x32, true); CHECK("a damaged frame", r->soc__DOT__key_code, 'a');
    send(0x5a); CHECK("enter", r->soc__DOT__buttons, 64);
    printf("keyboard: 8 checks, %d wrong\n", fail);
    return wrong || fail || bad_sync || lit == 0 || total == 0;
}
