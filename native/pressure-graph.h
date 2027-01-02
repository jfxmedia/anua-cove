// Same cell traversal and pair order as createPressure.prepare(). The
// projection uses previousCount before the later rows' reverse links.
static inline int pressureCell(double x) {
    const double q = __builtin_floor(x / search);
    if (q >= -2147483648. && q < 2147483648.) return int(q) & 31;
    // Match the low five bits of JS ToInt32 even outside the local grid.
    return __builtin_isfinite(q) ? int(q - 32 * __builtin_floor(q / 32)) : 0;
}

extern "C" void prepare(unsigned count, int width) {
    if (count > capacity) __builtin_trap();
    // One-based links make zero an empty cell. Clear only occupied heads
    // between passes, without a full 32³ scan or a generation counter.
    static_assert(capacity + 32 * 32 * 32 <= 65536);
    static unsigned short next[capacity + 32 * 32 * 32], occupied[capacity];
    static unsigned short links[capacity][maxNeighbours];
    static unsigned char degree[capacity];
    unsigned used = 0;
    for (unsigned i = 0; i < count; ++i) {
        const double x = input[8*i], y = input[8*i + 1], z = input[8*i + 2];
        const int a = pressureCell(x), b = pressureCell(y), c = pressureCell(z);
        unsigned n = 0;
        for (int k = c - 1; k <= c + 1; ++k) {
            for (int l = b - 1; l <= b + 1; ++l) {
                const unsigned row = capacity + ((k & 31) << 10) + ((l & 31) << 5);
                for (int m = a - 1; m <= a + 1; ++m) {
                    unsigned prev = row + (m & 31);
                    while (unsigned id = next[prev]) {
                        const unsigned j = id - 1, r = 8*j;
                        const double dx = input[r] - x, dy = input[r + 1] - y, dz = input[r + 2] - z;
                        if (dx*dx + dy*dy + dz*dz >= search*search) {
                            prev = j;
                            continue;
                        }
                        if (width && (int(input[8*i + 7]) & 15)) {
                            const int tag = int(input[8*i + 7]);
                            const int d = (int(input[r + 7]) >> 4) - (tag >> 4);
                            const int corner = d == -width - 1 ? 1 : d == 1 - width ? 2 :
                                               d == width - 1 ? 4 : d == width + 1 ? 8 : 0;
                            if (tag & corner) {
                                prev = j;
                                continue;
                            }
                        }
                        links[i][n++] = j;
                        links[j][degree[j]++] = i;
                        // Remove a saturated row without changing the order
                        // of the remaining candidates, even at a cell head.
                        if (degree[j] == maxNeighbours) next[prev] = next[j];
                        else prev = j;
                        if (n == maxNeighbours) goto complete;
                    }
                }
            }
        }
    complete:
        degree[i] = previousCount[i] = n;
        if (n < maxNeighbours) {
            const unsigned cell = capacity + (c << 10) + (b << 5) + a;
            if (!next[cell]) occupied[used++] = cell;
            next[i] = next[cell];
            next[cell] = i + 1;
        }
    }
    while (used) next[occupied[--used]] = 0;

    neighbors[0] = count;
    unsigned cursor = count + 2;
    for (unsigned i = 0; i < count; ++i) {
        neighbors[i + 1] = cursor;
        for (unsigned j = 0; j < degree[i]; ++j) neighbors[cursor++] = links[i][j];
    }
    neighbors[count + 1] = cursor;
}
