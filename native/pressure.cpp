// The same symmetric graph and two projections as particle-pressure.js.
// Typed views over these arrays go straight to queue.writeBuffer.
constexpr int capacity = 3072, maxNeighbours = 40;
constexpr double supportRadius = 0.108, search = supportRadius * 1.08;
constexpr double poly6 = 1243.6822631370067; // 315 / (64 π h³)

extern "C" {
float input[8 * capacity];
unsigned neighbors[(maxNeighbours + 1) * capacity + 2];
float result[4 * capacity];
}
static unsigned char previousCount[capacity];
static double constraints[8 * capacity];
static float offsets[4 * capacity];

#include "pressure-graph.h"
#include "pressure-solve.h"
