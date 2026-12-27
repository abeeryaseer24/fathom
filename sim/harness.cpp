// Runs the Verilog itself (through Verilator) on a list of programs and records what every pin did, every cycle.
// The memory outside the chip is written again here, separately from the Rust version.
#include "Vplumb.h"
#include "verilated.h"
#include <cstdio>
#include <cstdint>
#include <vector>
#include <cstring>
double sc_time_stamp() { return 0; }
static std::vector<uint32_t> ram, fb, pal;
static uint32_t rd(uint32_t a) {
    uint32_t w = a >> 2;
    if (a < 0x10000000u) return w < ram.size() ? ram[w] : 0;
    if (a >= 0x10000000u && a < 0x10040000u) return fb[(a - 0x10000000u) >> 2];
    if (a >= 0x10040000u && a < 0x10040400u) return pal[(a - 0x10040000u) >> 2];
    return 0;
}
static void put(uint32_t &m, uint32_t d, int s) { for (int i = 0; i < 4; i++) if (s >> i & 1) { uint32_t k = 0xffu << (8 * i); m = (m & ~k) | (d & k); } }
int main(int argc, char **argv) {
    FILE *in = fopen(argv[1], "rb"), *out = fopen(argv[2], "wb");
    uint32_t n;
    if (!in || !out || fread(&n, 4, 1, in) != 1) return 2;
    uint64_t total = 0;
    for (uint32_t j = 0; j < n; j++) {
        uint32_t h[5]; // image words, ram words, max cycles, stimulus on, tohost (0 = none)
        if (fread(h, 4, 5, in) != 5) return 3;
        ram.assign(h[1], 0); fb.assign(65536, 0); pal.assign(256, 0);
        if (fread(ram.data(), 4, h[0], in) != h[0]) return 4;
        Vplumb *t = new Vplumb;
        uint32_t ird = 0, drd = 0, vc = 0, c = 0;
        std::vector<uint32_t> tr;
        bool stop = false;
        for (; c < h[2] && !stop; c++) {
            t->rst = c == 0; t->imem_rdata = ird; t->dmem_rdata = drd;
            if (h[3]) { t->buttons = ((c >> 9) * 0x9E37u) & 0xffff; t->key_strobe = c % 977 == 500; t->key_code = c & 0x7f; t->frame_tick = c % 1500 == 7; }
            else { t->buttons = 0; t->key_strobe = 0; t->key_code = 0; t->frame_tick = vc == 209999; }
            t->clk = 0; t->eval();
            uint32_t f = t->dmem_en | t->dmem_wstrb << 1 | t->video_page << 5 | t->wb_valid << 6 | t->wb_wen << 7 | t->wb_rd << 8;
            uint32_t rec[6] = {t->imem_addr, f, t->dmem_addr, t->dmem_wdata, t->wb_pc, t->wb_data};
            tr.insert(tr.end(), rec, rec + 6);
            uint32_t ia = t->imem_addr, da = t->dmem_addr, wd = t->dmem_wdata; int en = t->dmem_en, s = t->dmem_wstrb;
            ird = (ia >> 2) < ram.size() ? ram[ia >> 2] : 0;
            if (en) {
                drd = rd(da);
                if (s) {
                    if (h[4] ? da == h[4] : (da >> 28 == 2 && (da & 0x1c) == 0x1c)) stop = true;
                    uint32_t w = da >> 2;
                    if (da < 0x10000000u) { if (w < ram.size()) put(ram[w], wd, s); }
                    else if (da < 0x10040000u) put(fb[(da - 0x10000000u) >> 2], wd, s);
                    else if (da < 0x10040400u) { put(pal[(da - 0x10040000u) >> 2], wd, s); pal[(da - 0x10040000u) >> 2] &= 0xffffff; }
                }
            }
            vc = vc == 209999 ? 0 : vc + 1;
            t->clk = 1; t->eval();
        }
        delete t;
        fwrite(&c, 4, 1, out); fwrite(tr.data(), 4, tr.size(), out);
        total += c;
    }
    fclose(out);
    printf("verilog: %u programs, %llu cycles\n", n, (unsigned long long)total);
}
