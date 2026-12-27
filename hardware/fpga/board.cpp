// The board around the FPGA: two memory chips, the flash chip, the screen and the buttons, each with the limits from its datasheet.
// board.exe pictures flash.bin want.rgb N [memory ns]   every dot of N pictures against the simulator
// board.exe panel    flash.bin                          buttons, sound and start-up
// board.exe broken   flash.bin                          one wrong byte in the flash: the program must not start
#include "Vcomputer.h"
#include "verilated.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
double sc_time_stamp() { return 0; }
typedef unsigned u32;
static Vcomputer* t;
static long wrongs = 0;
static void fail(const char* what) { if (++wrongs <= 12) printf("  broken rule: %s\n", what); }

// All times in ns. A leg changes between LEG_MIN and LEG_MAX after the clock edge: the FPGA datasheet says 2.51 with no load,
// the rest is room for the wires and two chips on each. Data must be there SETUP before the edge that catches it.
const double T = 1000 / 37.5, LEG_MIN = 1, LEG_MAX = 6, SETUP = 4.16;
static double now = 0;

struct Memory { // two IS61WV25616BLL-10
    double tAA = 10, tDOE = 4.5, tBA = 6.5, tHZOE = 4, tPWE = 8, tSD = 6, tAW = 8;
    std::vector<u32> cell = std::vector<u32>(1 << 18);
    u32 a = 0, d = 0, be = 15; bool oe = false, we = false, drive = false;       // oe, we: true while active
    double ta = -99, toe = -99, tbe = -99, twe = -99, td = -99, toff = -99, tundrive = -99;
    long reads = 0, writes = 0; double slack = 1e9;
    u32 q0 = 0, q1 = 0; bool din_ok = true;
    void edge(bool rising) {
        if (rising) {
            if (oe) {                                                            // what the legs catch now
                double ready = std::max({ ta + LEG_MAX + tAA, toe + LEG_MAX + tDOE, tbe + LEG_MAX + tBA });
                slack = std::min(slack, now - SETUP - ready);
                t->mem_d_in = ready > now - SETUP ? 0xbadbad00u ^ cell[a] : cell[a]; reads++;
            } else t->mem_d_in = rand() * 65537u;                                // nobody drives the wires
        }
    }
    // The new leg values after an edge. w is the write wire.
    void legs(u32 na, u32 nd, u32 nbe, bool noe, bool ndrive) {
        if (we && (na != a || nbe != be)) fail("address or lanes moved during a write");
        if (na != a && now - twe_end < LEG_MAX - LEG_MIN) fail("address moved too soon after a write");
        if (na != a) { a = na; ta = now; }
        if (nbe != be) { be = nbe; tbe = now; }
        if (noe != oe) { oe = noe; if (oe) toe = now; else toff = now; }
        if (ndrive != drive) { drive = ndrive; if (drive) { td = now; if (now + LEG_MIN < toff + LEG_MAX + tHZOE) fail("FPGA drives the wires before the memory let go"); } else if (now - twe_end < LEG_MAX - LEG_MIN) fail("data gone too soon after a write"); }
        if (drive && nd != d) td = now;
        d = nd;
        if (drive && oe) fail("both sides drive the data wires");
    }
    double twe_end = -99;
    void write_wire(bool active) {
        if (active == we) return;
        we = active;
        if (we) { twe = now; if (ta + LEG_MAX > now + LEG_MIN || tbe + LEG_MAX > now + LEG_MIN) fail("write began before the address was steady"); if (oe) fail("write while reading"); return; }
        twe_end = now;
        const double skew = LEG_MAX - LEG_MIN;
        if (!drive || now - td - skew < tSD) fail("data came too late for the write");
        if (now - twe - skew < tPWE) fail("write pulse too short");
        if (now - ta - skew < tAW) fail("address too late for the write");
        u32 m = 0; for (int i = 0; i < 4; i++) if (!(be >> i & 1)) m |= 0xffu << 8 * i;
        cell[a] = (cell[a] & ~m) | (d & m); writes++;
    }
} mem;

struct Flash { // W25Q32JV. The FPGA leaves it asleep after reading its own circuit.
    std::vector<unsigned char> data; bool asleep = true, was = false; int n = 0; u32 cmd = 0, at = 0; double tcs = 0, twake = -1e9; long bytes = 0;
    void step() {
        if (t->flash_cs_n) { if (n) { if (n == 8 && cmd == 0xab) { asleep = false; twake = now; } tcs = now; } n = 0; cmd = 0; was = t->flash_sck; return; }
        if (t->flash_sck && !was) {
            if (n == 0) { if (now < 20000) fail("flash used before it is ready"); if (!asleep && now - twake < 3000) fail("flash used too soon after waking"); }
            if (n < 32) cmd = cmd << 1 | t->flash_mosi;
            if (++n == 32) { if (asleep) fail("flash read while asleep"); if (cmd >> 24 != 3) fail("unknown flash command"); at = (cmd & 0xffffff) * 8; }
        }
        if (!t->flash_sck && was && n >= 32) { t->flash_miso = asleep || at / 8 >= data.size() ? 1 : data[at / 8] >> (7 - at % 8) & 1; at++; }
        was = t->flash_sck;
    }
} flash;

struct Screen { // ILI9341 with eight data wires
    bool wr = true, rst = false; int byte = -1, dc = -1; double tdata = 0, tfall = -99, trise = -99, tup = 0, tsleep = 1e15, treset = 0;
    int cmd = -1, n = 0; std::vector<int> arg; int c0 = 0, c1 = 239, p0 = 0, p1 = 319, c = 0, p = 0, hi = 0, madctl = 0, bits = 0; bool awake = false, on = false, pend = false;
    std::vector<unsigned short> dots = std::vector<unsigned short>(320 * 240); long count = 0, total = 0; int pictures = 0; bool fresh = false; double tpic = 0, longest = 0;
    void step() {
        if (t->lcd_rst_n != rst) { rst = t->lcd_rst_n; if (rst) { if (now - treset < 10000) fail("screen reset too short"); tup = now; } }
        int b = t->lcd_d, k = t->lcd_dc;
        if (b != byte || k != dc) { if (!pend && now - trise < 10 + 5) fail("screen data changed too soon after a write"); byte = b; dc = k; tdata = now; }
        if (t->lcd_wr_n == wr) return;
        wr = t->lcd_wr_n;
        if (!wr) { if (now - trise < 15 + 5) fail("screen write wire high too short"); if (now - tfall < 66) fail("screen written too fast"); tfall = now; return; }
        if (now - tfall < 15 + 5 || now - tdata < 10 + 5) fail("screen write too short");
        trise = now; total++;
        if (!rst) { fail("screen written during reset"); return; }
        if (now - tup < 120e6) fail("screen used less than 120 ms after reset");
        if (!dc) {
            if (cmd == 0x2c && count != 76800) fail("a picture with the wrong number of dots");
            cmd = byte; n = 0; arg.clear();
            if (cmd == 0x11) { awake = true; tsleep = now; }
            if (cmd == 0x29) { if (now - tsleep < 120e6) fail("screen turned on less than 120 ms after waking"); on = true; }
            if (cmd == 0x2c) { c = c0; p = p0; hi = 0; count = 0; tpic = now; if (c1 != 319 || p1 != 239) fail("wrong window"); }
            return;
        }
        if (cmd == 0x2c) {
            if (!(n++ & 1)) { hi = byte; return; }
            if (c < 320 && p < 240) dots[p * 320 + c] = hi << 8 | byte;
            if (++c > c1) { c = c0; if (++p > p1) p = p0; }
            if (++count == 76800) { pictures++; fresh = true; longest = std::max(longest, now - tpic); }
            return;
        }
        arg.push_back(byte);
        if (cmd == 0x36) madctl = byte;
        if (cmd == 0x3a) bits = byte;
        if (cmd == 0x2a && arg.size() == 4) { c0 = arg[0] << 8 | arg[1]; c1 = arg[2] << 8 | arg[3]; }
        if (cmd == 0x2b && arg.size() == 4) { p0 = arg[0] << 8 | arg[1]; p1 = arg[2] << 8 | arg[3]; }
    }
} lcd;

static long pwm_high = 0, pwm_all = 0;
// One fast clock. The memory legs have their registers in the leg, as in console.v; they are modelled here.
static void cycle() {
    u32 a = t->mem_a, d = t->mem_d_out, be = t->mem_be_n; bool oe = !t->mem_oe_n, dr = t->mem_d_drive, we = !t->mem_we_n;
    // rising edge: the legs take what was ready before it
    mem.edge(true);
    u32 caught = t->mem_d_in; static u32 leg = 0; t->mem_d_in = leg; // the design still sees the old value at this edge
    t->fast = 1; t->eval();
    leg = caught; t->mem_d_in = leg; t->eval();
    mem.write_wire(we);
    mem.legs(a, d, be, oe, dr);
    flash.step(); lcd.step(); pwm_high += t->audio_pwm; pwm_all++;
    now += T / 2;
    t->fast = 0; t->eval();
    mem.write_wire(!t->mem_we_n);                                   // the write wire follows on both edges
    now += T / 2;
}
static bool next_picture(double limit_ms = 60) { double end = now + limit_ms * 1e6; lcd.fresh = false; while (!lcd.fresh) { cycle(); if (now > end) return false; } return true; }
static void check(const char* what, bool ok) { printf("  %s %s\n", ok ? "ok   " : "WRONG", what); if (!ok) wrongs++; }

int main(int argc, char** argv) {
    std::string mode = argv[1]; srand(1);
    FILE* f = fopen(argv[2], "rb"); int ch; while ((ch = fgetc(f)) != EOF) flash.data.push_back(ch); fclose(f);
    for (u32& c : mem.cell) c = rand() * 65537u + rand();           // real memory wakes up full of nonsense
    if (argc > 5) mem.tAA = atof(argv[5]);
    if (mode == "broken") flash.data[0x40000 + 4000] ^= 4;
    t = new Vcomputer; t->buttons_n = 127; t->ok = 0; t->fast = 0; t->eval();
    for (int i = 0; i < 100; i++) cycle();
    t->ok = 1;
    if (mode == "broken") {
        int changes = 0; bool was = t->led; long n = 0;
        while (now < 2.5e9) { cycle(); if (t->led != was) { changes++; was = t->led; } n++; }
        check("the light blinks", changes >= 3); check("no picture is sent", lcd.pictures == 0);
        return wrongs != 0;
    }
    while (!t->led) { cycle(); if (now > 2e9) { printf("never started\n"); return 1; } }
    printf("  Plumb starts %.0f ms after power-on, %ld words written before that\n", now / 1e6, mem.writes);
    if (lcd.bits != 0x55 || !(lcd.madctl & 0x20) || !lcd.on) { printf("  screen not set up\n"); return 1; }
    if (mode == "panel") {
        next_picture(); next_picture(); next_picture();
        auto seen = [] { int b = 0; for (int i = 0; i < 7; i++) if ((lcd.dots[20 * 320 + i * 40 + 20] >> 5 & 63) > 40) b |= 1 << i; return b; };
        check("nothing pressed", seen() == 0); check("backlight on", t->lcd_light);
        const char* name[] = { "left", "right", "up", "down", "A", "B", "start" };
        for (int i = 0; i < 7; i++) {
            for (int k = 0; k < 40; k++) { t->buttons_n = 127 ^ (k & 1 ? 1 << i : 0); for (int c = 0; c < 2000; c++) cycle(); } // 2 ms of bouncing
            t->buttons_n = 127 ^ 1 << i; for (int k = 0; k < 4; k++) next_picture();
            check(name[i], seen() == 1 << i);
        }
        t->buttons_n = 127 ^ 0x51; for (int k = 0; k < 4; k++) next_picture(); check("left, A and start together", seen() == 0x51);
        // the sound: average each 256 clocks and count how often it crosses the middle
        double start = now, lo = 1, hi = 0, first = 0, last = 0; int ups = 0; bool above = true;
        while (now - start < 200e6) { long h = 0; for (int i = 0; i < 256; i++) { long b = pwm_high; cycle(); h += pwm_high - b; } double v = h / 256.0; lo = std::min(lo, v); hi = std::max(hi, v);
            if (v > .6 && !above) { above = true; ups++; if (!first) first = now; last = now; } else if (v < .4) above = false; }
        double hz = (ups - 1) / (last - first) * 1e9; printf("  tone: %.1f Hz, width from %.0f%% to %.0f%%\n", hz, lo * 100, hi * 100);
        check("440 Hz", fabs(hz - 440) < 1); check("amplifier on", t->audio_on);
    } else {
        int N = atoi(argv[4]); f = fopen(argv[3], "rb"); std::vector<unsigned char> want(230400);
        fread(want.data(), 1, want.size(), f);                       // the simulator's picture 0 is before the first tick
        long wrong = 0, dots = 0, lit = 0; int early = 0, badpics = 0; double prev = 0; bool good = false;
        for (int k = 1; k <= N; k++) {
            if (!next_picture()) { printf("  no picture %d\n", k); return 1; }
            if (prev && fabs(lcd.tpic - prev - 210000 * 80) > 1000) fail("a picture came late");
            prev = lcd.tpic;
            if (fread(want.data(), 1, want.size(), f) != want.size()) { printf("  missing reference picture\n"); return 1; }
            long w = 0, l = 0;
            for (int i = 0; i < 76800; i++) { int e = want[i * 3] >> 3 << 11 | want[i * 3 + 1] >> 2 << 5 | want[i * 3 + 2] >> 3; if (lcd.dots[i] != e) { if (!w && good) printf("  picture %d at %d,%d: %04x, expected %04x\n", k, i % 320, i / 320, lcd.dots[i], e); w++; } l += e != 0; }
            if (!w && l) good = true;
            if (good) { wrong += w; dots += 76800; lit += l; badpics += w > 0; } else early++;
        }
        printf("  %d pictures compared, %ld dots, %ld wrong, %ld not black; %d before the program first shows a page\n", N - early, dots, wrong, lit, early);
        if (wrong || !dots || early > 4) wrongs++;
        printf("  sending one picture takes at most %.1f of 16.8 ms\n", lcd.longest / 1e6);
    }
    printf("  memory: %ld reads, %ld writes, tightest read has %.1f ns to spare; %ld bytes to the screen\n", mem.reads, mem.writes, mem.slack, lcd.total);
    printf("  %ld broken rules or wrong answers\n", wrongs);
    return wrongs != 0;
}
