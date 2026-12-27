// Draws the copper. Every net gets a path on a 0.1 mm grid; where two nets want the same place, the place gets dearer and both try again.
//   route geometry.txt tracks.txt [seconds]
// Layers: 0 front, 1 back. The two inner layers are whole sheets: ground, and 3.3 V. A leg on those nets only needs a hole down to its sheet.
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <queue>
#include <string>
#include <vector>
using namespace std;
const double G = 0.1, CLR = 0.16, VIA = 0.6, HOLE = 0.3, EDGE = 0.4, HOLECLR = 0.27;   // mm; CLR is the 0.15 rule plus a little for the grid
const double WID[2] = {0.15, 0.35};
struct Pad { string id; int net, lay; double hole; bool npth; double x, y; vector<pair<double, double>> p; };
struct Net { string name; int cls = 0; bool sheet = false; vector<int> pads; vector<vector<int>> paths; vector<int> marks[3]; };
int NX, NY, N; double BW, BH; vector<Pad> pads; vector<Net> nets; map<string, int> ids;
vector<int> own[3][2];          // whose fixed copper is too close: kind (thin, wide, hole) and layer. 0 nobody, -1 several or never
vector<unsigned char> occ[3][2]; vector<float> hist[2]; vector<char> noHole;
double segd(double px, double py, double ax, double ay, double bx, double by) { double dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? max(0., min(1., ((px - ax) * dx + (py - ay) * dy) / l)) : 0; return hypot(px - ax - t * dx, py - ay - t * dy); }
double dist(const Pad &a, double x, double y) { bool in = false; double d = 1e9; size_t n = a.p.size(); for (size_t i = 0, j = n - 1; i < n; j = i++) { auto &A = a.p[i], &B = a.p[j]; if ((A.second > y) != (B.second > y) && x < (B.first - A.first) * (y - A.second) / (B.second - A.second) + A.first) in = !in; d = min(d, segd(x, y, A.first, A.second, B.first, B.second)); } return in ? -d : d; }
template <class F> void around(const Pad &a, double r, F f) { double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (auto &q : a.p) { x0 = min(x0, q.first); x1 = max(x1, q.first); y0 = min(y0, q.second); y1 = max(y1, q.second); } for (int j = max(0, int((y0 - r) / G)); j <= min(NY - 1, int((y1 + r) / G) + 1); j++) for (int i = max(0, int((x0 - r) / G)); i <= min(NX - 1, int((x1 + r) / G) + 1); i++) f(j * NX + i, dist(a, i * G, j * G)); }
vector<int> stampv; int stampn = 0; vector<pair<int, int>> disc(double r) { vector<pair<int, int>> v; int k = int(r / G) + 1; for (int y = -k; y <= k; y++) for (int x = -k; x <= k; x++) if (hypot(x, y) * G < r - 1e-9) v.push_back({x, y}); return v; }
vector<pair<int, int>> D[3][3];   // [what is there: thin, wide, hole][what wants to pass]
const double half(int k) { return k == 2 ? VIA / 2 : WID[k] / 2; }
// node: layer * N + cell. A step between layers is a hole.
void marksOf(Net &n) { for (auto &m : n.marks) m.clear();
  for (int q = 0; q < 3; q++) { stampn++; auto put = [&](int l, int c, int k) { int x = c % NX, y = c / NX; for (auto &d : D[k][q]) { int a = x + d.first, b = y + d.second; if (a < 0 || b < 0 || a >= NX || b >= NY) continue; int id = l * N + b * NX + a; if (stampv[id] != stampn) { stampv[id] = stampn; n.marks[q].push_back(id); } } };
    for (auto &p : n.paths) for (size_t i = 0; i < p.size(); i++) { put(p[i] / N, p[i] % N, n.cls); if (i && p[i] / N != p[i - 1] / N) { put(0, p[i] % N, 2); put(1, p[i] % N, 2); } if (n.sheet && i + 1 == p.size()) { put(0, p[i] % N, 2); put(1, p[i] % N, 2); } } } }
void apply(Net &n, int s) { for (int q = 0; q < 3; q++) for (int id : n.marks[q]) occ[q][id / N][id % N] += s; }
vector<float> best; vector<int> from, seen; int tick = 0; float pres = 0.5;
vector<char> ownVia; // cells too near one of this net's own holes
bool holeOK(int net, int c) { return !noHole[c] && (own[2][0][c] == 0 || own[2][0][c] == net) && (own[2][1][c] == 0 || own[2][1][c] == net) && !ownVia[c]; }
// one connection: from the cells in src to a pad (or, for a sheet net, to any place where a hole fits)
bool search(Net &n, int id, const vector<int> &src, int goal, vector<int> &path) {
  const Pad *g = goal >= 0 ? &pads[goal] : nullptr; tick++; typedef pair<float, int> Q; priority_queue<Q, vector<Q>, greater<Q>> q; int gx = g ? lround(g->x / G) : 0, gy = g ? lround(g->y / G) : 0;
  auto H = [&](int v) { if (!g) return 0.f; int x = abs(v % N % NX - gx), y = abs(v % N / NX - gy); return max(0.f, max(x, y) + 0.4142f * min(x, y) - 12); };
  auto push = [&](int v, float c, int f) { if (seen[v] == tick && best[v] <= c) return; seen[v] = tick; best[v] = c; from[v] = f; q.push({c + H(v), v}); };
  for (int v : src) push(v, 0, -1);
  static const int dx[8] = {1, 1, 0, -1, -1, -1, 0, 1}, dy[8] = {0, 1, 1, 1, 0, -1, -1, -1};
  while (!q.empty()) { auto [f, v] = q.top(); q.pop(); float c = best[v]; if (f > c + H(v) + 1e-3) continue; int l = v / N, cell = v % N, x = cell % NX, y = cell / NX;
    bool end = g ? (g->lay >> l & 1) && dist(*g, x * G, y * G) < -min(0.05, WID[n.cls] / 4) : from[v] == -2;
    if (end) { path.clear(); for (int a = v; a >= 0; a = from[a]) { path.push_back(a); if (from[a] == -2) { a = -1; break; } if (from[a] == -1) break; } reverse(path.begin(), path.end()); return true; }
    int back = from[v] >= 0 && from[v] / N == l ? from[v] % N : -1, ox = back >= 0 ? x - back % NX : 0, oy = back >= 0 ? y - back / NX : 0;
    for (int d = 0; d < 8; d++) { int a = x + dx[d], b = y + dy[d]; if (a < 0 || b < 0 || a >= NX || b >= NY) continue; int t = b * NX + a, o = own[n.cls][l][t]; if (o != 0 && o != id) continue;
      if ((ox || oy) && ox * dx[d] + oy * dy[d] < 0) continue; float w = (d & 1 ? 1.4142f : 1) * (1 + hist[l][t]) * (1 + pres * occ[n.cls][l][t]); if ((ox || oy) && (ox != dx[d] || oy != dy[d])) w += ox * dx[d] + oy * dy[d] > 0 ? 0.6 : 2.5; push(l * N + t, c + w, v); }
    if (holeOK(id, cell)) { float w = (g ? 14 : 5) * (1 + hist[0][cell] + hist[1][cell]) * (1 + pres * (occ[2][0][cell] + occ[2][1][cell]));
      if (g) { int o = own[n.cls][1 - l][cell]; if (o == 0 || o == id) push((1 - l) * N + cell, c + w, v); }
      else { // a finished stub: keep the way here, cost included, as an end node
        static vector<int> dummy; if (seen[v] == tick) { // treat as the end when nothing cheaper is left
          float total = c + w; if (total <= (q.empty() ? 1e9f : q.top().first) + 1e-3f) { path.clear(); for (int a = v; a >= 0; a = from[a]) path.push_back(a); reverse(path.begin(), path.end()); return true; }
          static vector<pair<float, int>> pend; pend.push_back({total, v}); // look at the nearest few others first
          if (pend.size() > 400 || q.empty()) { auto m = *min_element(pend.begin(), pend.end()); (void)m; }
          // remember the cheapest end so far and stop when the frontier passes it
          extern float endCost; extern int endNode, endTick; if (endTick != tick) { endTick = tick; endCost = 1e9; } if (total < endCost) { endCost = total; endNode = v; } pend.clear(); } } }
    if (!g) { extern float endCost; extern int endNode, endTick; if (endTick == tick && endCost <= (q.empty() ? 1e9f : q.top().first)) { path.clear(); for (int a = endNode; a >= 0; a = from[a]) path.push_back(a); reverse(path.begin(), path.end()); return true; } } }
  return false; }
float endCost = 1e9; int endNode = -1, endTick = -1;
void padCells(const Pad &p, vector<int> &v, double in) { around(p, 0, [&](int c, double d) { if (d < -in) for (int l = 0; l < 2; l++) if (p.lay >> l & 1) v.push_back(l * N + c); }); }
void blockVia(int c) { static auto d = disc(HOLE + 0.27); int x = c % NX, y = c / NX; for (auto &e : d) { int a = x + e.first, b = y + e.second; if ((e.first || e.second) && a >= 0 && b >= 0 && a < NX && b < NY) ownVia[b * NX + a] = 1; } }
int failed = 0;
void routeNet(int id) { Net &n = nets[id]; n.paths.clear(); fill(ownVia.begin(), ownVia.end(), 0); double in = min(0.05, WID[n.cls] / 4);
  auto learn = [&](vector<int> &p) { for (size_t i = 1; i < p.size(); i++) if (p[i] / N != p[i - 1] / N) blockVia(p[i] % N); };
  if (n.sheet) { for (int k : n.pads) { if (pads[k].hole > 0) continue; vector<int> s, p; padCells(pads[k], s, in); if (!search(n, id, s, -1, p)) { failed++; printf("no way out for %s\n", pads[k].id.c_str()); continue; } blockVia(p.back() % N); n.paths.push_back(p); } }
  else { vector<int> todo = n.pads, tree; if (todo.size() > 1) { padCells(pads[todo[0]], tree, in); vector<int> done{todo[0]}; todo.erase(todo.begin());
      while (!todo.empty()) { size_t bi = 0; double bd = 1e9; for (size_t i = 0; i < todo.size(); i++) for (int d : done) { double e = hypot(pads[todo[i]].x - pads[d].x, pads[todo[i]].y - pads[d].y); if (e < bd) { bd = e; bi = i; } }
        int k = todo[bi]; todo.erase(todo.begin() + bi); done.push_back(k); vector<int> p; if (!search(n, id, tree, k, p)) { failed++; printf("no way to %s (%s)\n", pads[k].id.c_str(), n.name.c_str()); continue; } learn(p); n.paths.push_back(p); tree.insert(tree.end(), p.begin(), p.end()); padCells(pads[k], tree, in); } } }
  marksOf(n); }
int clash(Net &n, bool learn) { int k = 0; auto at = [&](int q, int l, int c) { if (occ[q][l][c] > 1) { k++; if (learn) hist[l][c] += 0.4; } }; for (auto &p : n.paths) for (size_t i = 0; i < p.size(); i++) { at(n.cls, p[i] / N, p[i] % N); if ((i && p[i] / N != p[i - 1] / N) || (n.sheet && i + 1 == p.size())) { at(2, 0, p[i] % N); at(2, 1, p[i] % N); } } return k; }
int main(int c, char **v) { FILE *f = fopen(v[1], "r"); double limit = c > 3 ? atof(v[3]) : 100; static char s[1 << 16]; nets.push_back({}); nets[0].name = "-";
  while (fgets(s, sizeof s, f)) { if (*s == 'B') { sscanf(s + 1, "%lf %lf", &BW, &BH); continue; } char a[64], b[64]; int off, m, np; Pad p; sscanf(s + 1, " %63s %63s %d %lf %d %lf %lf %d%n", a, b, &p.lay, &p.hole, &np, &p.x, &p.y, &m, &off); p.id = a; p.npth = np; char *t = s + 1 + off; while (m--) { double x = strtod(t, &t), y = strtod(t, &t); p.p.push_back({x, y}); }
    string nm = b; if (!strcmp(b, "-")) p.net = -1; else { if (!ids.count(nm)) { ids[nm] = nets.size(); Net n; n.name = nm; static const char *wide[] = {"+1V2", "VBUS_IN", "VBUS", "VBAT", "VSYS", "VSW", "SPK_P", "SPK_N", "VCCPLL", "GNDPLL"}; for (auto w : wide) if (nm == w) n.cls = 1; n.sheet = nm == "GND" || nm == "+3V3"; if (n.sheet) n.cls = 1; nets.push_back(n); } p.net = ids[nm]; } bool twin = false; if (p.net > 0) for (int k : nets[p.net].pads) twin |= pads[k].x == p.x && pads[k].y == p.y; if (p.net > 0 && !twin) nets[p.net].pads.push_back(pads.size()); pads.push_back(p); }
  NX = lround(BW / G) + 1; NY = lround(BH / G) + 1; N = NX * NY; for (int q = 0; q < 3; q++) for (int l = 0; l < 2; l++) { own[q][l].assign(N, 0); occ[q][l].assign(N, 0); } for (auto &h : hist) h.assign(N, 0); noHole.assign(N, 0); ownVia.assign(N, 0); stampv.assign(2 * N, 0); best.assign(2 * N, 0); from.assign(2 * N, 0); seen.assign(2 * N, 0);
  for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) D[a][b] = disc(half(a) + half(b) + CLR);
  for (auto &p : pads) for (int q = 0; q < 3; q++) { double r = half(q) + (p.npth ? HOLECLR : CLR); around(p, r, [&](int k, double d) { if (d >= r - 1e-9) return; for (int l = 0; l < 2; l++) if (p.npth || p.lay >> l & 1) { int &o = own[q][l][k]; int me = p.net > 0 ? p.net : -1; o = o == 0 || o == me ? me : -1; } if (q == 2 && d < (p.hole > 0 ? VIA / 2 + 0.1 : VIA / 2 + 0.02)) noHole[k] = 1; }); }
  for (int j = 0; j < NY; j++) for (int i = 0; i < NX; i++) { double x = i * G, y = j * G, e = min(min(x, BW - x), min(y, BH - y)), R = 4; double cx = x < R ? R : x > BW - R ? BW - R : x, cy = y < R ? R : y > BH - R ? BH - R : y; if (cx != x && cy != y) e = min(e, R - hypot(x - cx, y - cy)); for (int q = 0; q < 3; q++) if (e < EDGE + half(q)) own[q][0][j * NX + i] = own[q][1][j * NX + i] = -1; }
  vector<int> order; for (size_t i = 1; i < nets.size(); i++) if (nets[i].pads.size() > 1) order.push_back(i);
  auto span = [&](int i) { double a = 1e9, b = -1e9, d = 1e9, e = -1e9; for (int k : nets[i].pads) { a = min(a, pads[k].x); b = max(b, pads[k].x); d = min(d, pads[k].y); e = max(e, pads[k].y); } return b - a + e - d; };
  sort(order.begin(), order.end(), [&](int a, int b) { bool s = nets[a].sheet, t = nets[b].sheet; return s != t ? s : span(a) < span(b); });
  auto t0 = chrono::steady_clock::now(); auto secs = [&] { return chrono::duration<double>(chrono::steady_clock::now() - t0).count(); }; int bad = 0, round = 0; vector<int> work = order;
  for (; round < 400 && secs() < limit; round++) { failed = 0; for (int id : work) { if (!nets[id].marks[0].empty()) apply(nets[id], -1); routeNet(id); apply(nets[id], 1); } work.clear(); int k = 0; for (int id : order) { int z = clash(nets[id], true); if (z) work.push_back(id); k += z; } bad = work.size(); if (round % 10 == 0 || !bad) printf("round %d: %d nets in conflict, %d places, %d impossible, %.0f s\n", round, bad, k, failed, secs()), fflush(stdout); if (!bad) break; pres = min(pres * 1.25f, 60.f); if (round % 3 == 2) rotate(work.begin(), work.begin() + work.size() / 2, work.end()); }
  FILE *o = fopen(v[2], "w"); double len = 0; int vias = 0; for (int id : order) { Net &n = nets[id]; for (auto &p : n.paths) { auto P = [&](int a) { return make_pair(a % N % NX * G, a % N / NX * G); }; size_t i = 0; while (i + 1 < p.size()) { if (p[i] / N != p[i + 1] / N) { auto a = P(p[i]); fprintf(o, "V %s %.1f %.1f\n", n.name.c_str(), a.first, a.second); vias++; i++; continue; } int st = p[i + 1] - p[i]; size_t j = i + 1; while (j + 1 < p.size() && p[j + 1] - p[j] == st && p[j + 1] / N == p[j] / N) j++; auto a = P(p[i]), b = P(p[j]); fprintf(o, "T %s %d %.2f %.1f %.1f %.1f %.1f\n", n.name.c_str(), p[i] / N, WID[n.cls], a.first, a.second, b.first, b.second); len += hypot(a.first - b.first, a.second - b.second); i = j; } if (n.sheet && !p.empty()) { auto a = P(p.back()); fprintf(o, "V %s %.1f %.1f\n", n.name.c_str(), a.first, a.second); vias++; } } }
  fclose(o); printf("%d nets in conflict, %d impossible; %.0f mm of copper, %d holes, %d rounds, %.0f s\n", bad, failed, len, vias, round + 1, secs()); return bad || failed; }
