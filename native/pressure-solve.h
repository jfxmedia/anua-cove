// Each pair uses one slot at each endpoint. Cache only the unprojected
// separation for this solve, including pairs outside the first support
// radius. Each pass visits the same pairs and applies its own offsets.
struct Separation { double x, y, z; };
static Separation separation[capacity * maxNeighbours / 2];

// Match src/particle-pressure.js. Arithmetic is double until each Float32
// store, including each separate impulse on a parcel. The two instantiations
// remove the offset and shear branches from the first projection.
template<bool finalPass>
static void pressureProjection(unsigned count) {
    #pragma clang fp contract(off)
    const auto hi = [](double x, double y) { return x > y ? x : y; };
    const auto lo = [](double x, double y) { return x < y ? x : y; };
    double* a = constraints;
    unsigned pair = 0;
    for (unsigned i = 0; i < count; ++i) {
        const unsigned p = 8*i, u = 4*i;
        const double wi = a[p+6] = input[p+3]*poly6;
        const double px = input[p], py = input[p+1], pz = input[p+2];
        double gx = 0, gy = 0, gz = 0, norm = 0, density = wi, sum = 0;
        const unsigned end = neighbors[i+1] + previousCount[i];
        for (unsigned e = neighbors[i+1]; e < end; ++e) {
            const unsigned j = neighbors[e], r = 8*j, v = 4*j;
            auto& delta = separation[pair++];
            if (!finalPass) delta = {
                (input[r] - px)/supportRadius,
                (input[r+1] - py)/supportRadius,
                (input[r+2] - pz)/supportRadius,
            };
            auto [x, y, z] = delta;
            if (finalPass) {
                x = x + offsets[v] - offsets[u];
                y = y + offsets[v+1] - offsets[u+1];
                z = z + offsets[v+2] - offsets[u+2];
            }
            const double d2 = x*x + y*y + z*z;
            if (d2 >= 1) continue;
            const double d = __builtin_sqrt(d2), wj = a[r+6];
            const double g = (64./7)*(1-d)*(1-d), gi = g*wi, gj = g*wj;
            const double nx = d > 1e-5 ? x/d : -1;
            const double ny = d > 1e-5 ? y/d : 0, nz = d > 1e-5 ? z/d : 0;
            gx += gj*nx;
            gy += gj*ny;
            gz += gj*nz;
            a[r] -= gi*nx;
            a[r+1] -= gi*ny;
            a[r+2] -= gi*nz;
            norm += gi*gj;
            a[r+3] += gi*gj;
            const double kernel = (1-d2)*(1-d2)*(1-d2);
            density += wj*kernel;
            a[r+4] += wi*kernel;
            sum += gj;
            a[r+5] += gi;
        }
        a[p] = gx;
        a[p+1] = gy;
        a[p+2] = gz;
        a[p+3] = norm;
        a[p+4] = density;
        a[p+5] = sum;
    }
    for (unsigned p = 0; p < 8*count; p += 8) {
        const double norm = a[p]*a[p] + a[p+1]*a[p+1] + a[p+2]*a[p+2] + a[p+3];
        a[p+7] = -hi(0, a[p+4]-1)/(norm + .01);
    }

    float* dst = finalPass ? result : offsets;
    pair = 0;
    for (unsigned i = 0; i < count; ++i) {
        const unsigned p = 8*i, u = 4*i;
        const double wi = a[p+6];
        // Each row touches only earlier parcels. Initialize i exactly once.
        for (unsigned k = 0; k < 3; ++k)
            dst[u+k] = finalPass ? offsets[u+k]*supportRadius*60 : 0;
        dst[u+3] = a[p+4];
        const unsigned end = neighbors[i+1] + previousCount[i];
        for (unsigned e = neighbors[i+1]; e < end; ++e) {
            const unsigned j = neighbors[e], r = 8*j, v = 4*j;
            auto [x, y, z] = separation[pair++];
            if (finalPass) {
                // The reference groups the offset difference here only.
                x += double(offsets[v]) - offsets[u];
                y += double(offsets[v+1]) - offsets[u+1];
                z += double(offsets[v+2]) - offsets[u+2];
            }
            const double d2 = x*x + y*y + z*z;
            if (d2 >= 1) continue;
            const double d = __builtin_sqrt(d2), wj = a[r+6];
            const double nx = d > 1e-5 ? x/d : -1;
            const double ny = d > 1e-5 ? y/d : 0, nz = d > 1e-5 ? z/d : 0;
            const double bound = .035/hi(1e-5, hi(a[p+5], a[r+5]));
            const double lambda = a[p+7] + a[r+7] - .008*hi(0, 1-d/.32);
            double push = hi(-bound, lambda)*(64./7)*(1-d)*(1-d);
            double dx, dy, dz;
            if (finalPass) {
                const double density = hi(a[p+4], a[r+4]);
                const double weight = (1-d2)*(1-d2)*(1-d2)/hi(1, density);
                const double cohesion = .15*hi(0, d-.28)*lo(1, hi(0, 10*(1-density)));
                push = push*supportRadius*60 + weight*cohesion;
                const double shear = weight*.055;
                dx = push*nx + shear*hi(-2, lo(2, double(input[r+4])-input[p+4]));
                dy = push*ny + shear*hi(-2, lo(2, double(input[r+5])-input[p+5]));
                dz = push*nz + shear*hi(-2, lo(2, double(input[r+6])-input[p+6]));
            } else {
                dx = push*nx;
                dy = push*ny;
                dz = push*nz;
            }
            dst[u] += wj*dx;
            dst[u+1] += wj*dy;
            dst[u+2] += wj*dz;
            dst[v] -= wi*dx;
            dst[v+1] -= wi*dy;
            dst[v+2] -= wi*dz;
        }
    }
}

extern "C" void solve() {
    pressureProjection<false>(neighbors[0]);
    pressureProjection<true>(neighbors[0]);
}
