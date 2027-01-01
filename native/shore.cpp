// WebAssembly kernels for the shore. No libc, allocator,
// imports, fast-math, lower precision or new integration time steps.
// See tools/compile-shore.mjs. swash.js and shallow-water.js remain the
// reference path and are exercised against these equations in Node.
#include <wasm_simd128.h>
using Byte = unsigned char;
// A survey reply contains consecutive byte spans going to disjoint
// slices of the original fields. The high bit selects the rotating
// next-foam page; all other destinations are fixed Wasm byte offsets.
struct SurveySpan { unsigned destination, bytes; };
extern "C" void unpackSurvey(const Byte* source, const SurveySpan* spans, int n, Byte* foam) {
    for (int i=0; i<n; ++i) {
        unsigned dest=spans[i].destination, bytes=spans[i].bytes;
        Byte* out = dest & 0x80000000u ? foam + (dest & 0x7fffffffu) : reinterpret_cast<Byte*>(dest);
        __builtin_memcpy(out, source, bytes);
        source += bytes;
    }
}
static inline double lo(double a, double b) { return a < b ? a : b; }
static inline double hi(double a, double b) { return a > b ? a : b; }
static inline double sat(double x) { return lo(1, hi(0,x)); }
static inline double absd(double a) { return __builtin_fabs(a); }
static inline double smooth(double a, double b, double x) {
    double t = sat((x - a) / (b - a));
    return t*t*(3 - 2*t);
}
// The clamped values fit signed i32. Use the signed conversion to avoid
// an unsigned floating-point conversion at every channel store.
static inline Byte pack(double x) { return (int) (lo(255, hi(0,x)) + .5); }
// These fields are already bounded fractions. Avoid saturating them
// again on every store. Heights and velocities still use pack().
static inline Byte fractionByte(double x) { return (int) (255*x + .5); }
// Shore contact samples regularly sit beyond these narrow transition
// intervals. Saturation is exactly 0 or 1 there; avoid evaluating the
// otherwise unused cubic. Keep the same double operations in the join.
static inline double boundedSmooth(double a, double b, double x) {
    if(x<=a)return 0;
    if(x>=b)return 1;
    double t=(x-a)/(b-a);
    return t*t*(3-2*t);
}
static inline double breaking(double swell, double rise, double depth, double y) {
    if (swell <= .014 || rise <= -.105 || depth <= .014) return 0;
    const double h = lo(.15, swell) + .75*hi(0,swell-.27);
    return boundedSmooth(.014, .065, swell) * boundedSmooth(-.105, .14, rise) * boundedSmooth(.014, .072, depth)
        * (1 - boundedSmooth(.01 + .85*h, .034 + 1.46*h, hi(0,-y)));
}

// Immutable coefficients and the time-varying boundary samples, in
// ascending shoreline-cell order. JS supplies the same analytical waves.
struct Site { double i, y, fx, fz, prox, nx, nz, weight, stream; };
struct State { double level, rate, crest, shear, u, v, foam; };
// Two half-open boxes per texture layer, shared with ContactHistory.
// The upper half of the cove is a narrow channel above a wide beach.
struct Rect {
    int left, top, right, bottom;
    void include(int x, int y) {
        if (!right) { *this = {x, y, x+1, y+1}; return; }
        if (x < left) left = x;
        if (y < top) top = y;
        if (x >= right) right = x+1;
        if (y >= bottom) bottom = y+1;
    }
};

extern "C" void swash(int count, int w, int n, int pageSize, const Site* sites, const State* state,
    float* film, float* wet, float* vx, float* vz, float* prev, float* high,
    float* drain, float* surge, const float* foam, float* next, Byte* data,
    Byte* current, Byte* signal, const Byte* active, float* dose, unsigned short* coat, Rect* changed,
    double dt, double rate, int first, double decay, double drainFilm, double surgeDecay,
    double foamDecay, double momentum, double retention, double skinDecay, double runoff) {
    const double step = lo(.115, dt), scale = lo(.18,dt)*w, load = lo(1,step*10);
    const int pages = n/pageSize;
    // At z = 3 m the broad cove becomes a narrow creek (15 of 36 m).
    const int rows = pageSize/w;
    const int homeSplit = (5*rows+11)/12;
    Byte* front = data + 4*n;
    for (int id=0; id<count; ++id) {
        const Site& b=sites[id];
        const State& s=state[id];
        const int i=int(b.i), j=4*i;
        const bool outer = i >= pageSize;
        const double k=scale/(outer ? 136 : 48);
        const double level=s.level, depth=level-b.y, prox=b.prox;
        const double contact=boundedSmooth(-.003,.005,depth), shelter=data[j+2]/255.;
        film[i]=hi(contact,film[i]*drainFilm);
        wet[i]=hi(boundedSmooth(-.011,.003,depth),wet[i]*(decay+(1-decay)*.37*shelter));
        const double a=b.weight, ocean=1-a;
        // Only the coupling strip needs both sources. Open water has
        // no local history derivative and a basin has no incident wave.
        double rise=s.rate, swell=s.crest, turbulence=0;
        if(a){
            const double local=first ? 0 : (level-prev[i])/dt;
            rise=ocean ? s.rate*ocean+a*local : local;
            swell=(ocean ? s.crest*ocean : 0)+(b.stream ? 0 : level*a);
            turbulence=s.shear*a;
        }
        const double br=(ocean ? ocean*breaking(swell,rise,depth,b.y) : 0)+turbulence*.85;
        const double speed=lo(1.42,hi(-.77,.98*rise+4.9*swell+.34*br));
        const double incoming=prox ? speed*(b.fx*b.nx+b.fz*b.nz)*ocean+a*(s.u*b.nx+s.v*b.nz) : 0;
        const double flow=boundedSmooth(-.031,.081,depth);
        // A fully coupled basin has no ocean contribution. Its own
        // velocity already accounts for the bed and contact boundaries.
        double tx=s.u, tz=s.v;
        if(ocean) {
            const double push=prox*(lo(0,incoming)*1.36+hi(0,incoming)*.46);
            const double out=(1-boundedSmooth(-.07,.095,rise))*(1-boundedSmooth(0,.25,depth))*.29;
            tx=flow*(speed*b.fx-push*b.nx-(outer?out*b.fx:0))*ocean+a*s.u;
            tz=flow*(speed*b.fz-push*b.nz-(outer?out*b.fz:out))*ocean+a*s.v;
        }
        const double meet=sat(-2.4*(vx[i]*tx+vz[i]*tz)+.34*turbulence);
        const double mix=momentum+(1-momentum)*a;
        vx[i]+=(tx-vx[i])*mix;
        vz[i]+=(tz-vz[i])*mix;
        current[j]=pack(128.+80.*vx[i]);
        current[j+1]=pack(128.+80.*vz[i]);
        current[j+2]=fractionByte(br);
        current[j+3]=fractionByte(sat(meet+.83*prox*hi(0,-incoming)));
        const double attack=prox ? sat(.44*speed+.86*hi(0,-incoming))*prox*boundedSmooth(-.105,.139,level)*(.63+.37*flow) : 0;
        const double power=sat(.94*absd(rise)+.35*absd(speed)*ocean+.33*turbulence+.29*br+.28*meet);
        signal[j]=pack(128+level*312);
        signal[j+1]=fractionByte(power);
        signal[j+3]=pack(128+126*lo(1,hi(-1,rise*2)));
        if(active[i]){
            const int local=i-(outer?pageSize:0), row=local/w, col=local-row*w;
            Rect* boxes = changed + 2*int(outer) + (row >= (outer ? (rows+1)/2 : homeSplit));
            const double drive=sat((1.12*attack+.24*power*flow)*(.72+.28*boundedSmooth(-.12,.14,rise)));
            const double reach=level+drive*(.225+.14*boundedSmooth(0,.42,rise));
            double down=0;
            for(int band=5;band>=0;--band){
                const int z=2*(i+n*band);
                const double y=band*.125;
                // No immersion or spray can reach this band. With no stored
                // or incoming film, its dose and packed bytes stay zero.
                if(reach-y<=-.14 && !down && !dose[z] && !dose[z+1])continue;
                const double immersed=boundedSmooth(-.046,.04,level-y)*contact;
                const double touch=hi(immersed,boundedSmooth(-.14,.085,reach-y)*drive);
                const double run=dose[z+1]*skinDecay+down;
                const double skin=lo(1,run+(1-run)*touch*load);
                const double held=dose[z]*retention, fraction=step*(1.59*touch+.38*skin);
                const double pore=held+((1-held)*fraction)/(1+.52*fraction);
                down=dose[z+1]*runoff;
                dose[z]=pore; dose[z+1]=skin;
                // WebAssembly is little-endian. Compare the two RG8
                // channels with one load and write them together.
                const unsigned short packed=fractionByte(pore) | (fractionByte(skin)<<8);
                if(coat[z/2]!=packed){
                    coat[z/2]=packed;
                    boxes[2*pages*band].include(col,row);
                }
            }
        }
        const double reach=level+.21*attack;
        high[i]=hi(reach,high[i]-dt*.015*rate*(1-.29*shelter));
        drain[i]=hi(reach,drain[i]-dt*.18);
        surge[i]=hi(attack,surge[i]*surgeDecay);
        front[j]=fractionByte(film[i]);
        front[j+1]=pack(255*(high[i]+.34));
        front[j+2]=pack(255*(drain[i]+.34));
        // Reserve open sand for the run-up contour after adjacent levels are solved.
        front[j+3]=!b.stream && b.y>=0 && !data[j+3] ? 0 : fractionByte(surge[i]);
        prev[i]=level;
        // In a fully local cell, only the pool or spring contributes foam.
        // Keep all the wetting and momentum work above for the rock faces.
        data[j]=fractionByte(wet[i]);
        if(!ocean){
            next[i]=s.foam;
            data[j+1]=pack(255.*next[i]);
            continue;
        }
        const double du=-k*vx[i], dv=-k*vz[i], x=__builtin_floor(du), y=__builtin_floor(dv);
        const double u=du-x, v=dv-y;
        const int m=i+int(x)+int(y)*w;
        const double advected=(m<(outer?pageSize:0)||m+w+1>=(outer?n:pageSize))?0:
            (foam[m]*(1-u)+foam[m+1]*u)*(1-v)+(foam[m+w]*(1-u)+foam[m+w+1]*u)*v;
        const double lead=(1-boundedSmooth(.004,.064,absd(depth)))*(.16+.73*boundedSmooth(-.13,.57,speed));
        const double ejected=prox*boundedSmooth(-.035,.105,depth)*sat(attack*1.85+hi(0,-incoming)*.58);
        const double src=hi(hi(lead,ejected),hi(.8*br,hi(meet*.9,.63*prox*flow*boundedSmooth(0,.12,level))));
        const double aged=hi(advected,foam[i]*(.48+.32*prox))*foamDecay;
        const double base=sat(hi(src,aged)+.17*src*aged*(1-aged));
        next[i]=base*ocean+a*s.foam;
        data[j+1]=pack(255.*next[i]);
    }
}

// Reconstruct two adjacent wet faces together. With no dry side the
// HLL signals need neither wall reflection nor rarefaction correction.
using Pair = __f64x2;
static inline Pair readPair(const double* p) { return (Pair)wasm_v128_load(p); }
static inline Pair smaller(Pair a, Pair b) { return (Pair)wasm_f64x2_pmin((v128_t)a,(v128_t)b); }
static inline Pair larger(Pair a, Pair b) { return (Pair)wasm_f64x2_pmax((v128_t)a,(v128_t)b); }
static inline Pair root(Pair a) { return (Pair)wasm_f64x2_sqrt((v128_t)a); }
static inline Pair magnitude(Pair a) { return (Pair)wasm_f64x2_abs((v128_t)a); }
static inline void fluxPair(double* a, double* b, Pair out, Pair in, bool vertical) {
    Pair left=readPair(a);
    if(vertical) {
        wasm_v128_store(a,(v128_t)(left-out));
        wasm_v128_store(b,(v128_t)(readPair(b)+in));
    } else {
        // Horizontal faces share the centre cell. It receives the first
        // flux before losing the second, exactly as in the scalar sweep.
        left[1]+=in[0];
        wasm_v128_store(a,(v128_t)(left-out));
        b[1]+=in[1];
    }
}

// Match FoamDrift.advance. The phase reset stays in JS. Keep double
// intermediates through the shear limiter and round only at field stores.
extern "C" void transport(int w, int n, double dt, double dx,
    const double* depth, const double* u, const double* v, const float* slip,
    const float* air, const float* rollX, const float* rollZ,
    const float* ax, const float* az, const float* bx, const float* bz,
    float* nextAX, float* nextAZ, float* nextBX, float* nextBZ) {
    const double strain=.35*dx;
    int rowEnd=w;
    for(int i=0;i<n;i++){
        if(i==rowEnd) rowEnd+=w;
        if(depth[i]<=.0005){
            nextAX[i]=nextAZ[i]=nextBX[i]=nextBZ[i]=0;
            continue;
        }
        const double travel=dt*(1.+slip[i]);
        double x=travel*u[i],z=travel*v[i];
        if(air[i]>0){
            const double follow=lo(.9,1.6*air[i]);
            x+=follow*(dt*rollX[i]-x);
            z+=follow*(dt*rollZ[i]-z);
        }
        const int a=x>0?i-1:i+1,b=z>0?i-w:i+w;
        const int sx=a>=rowEnd-w && a<rowEnd && depth[a]>.0005?a:i;
        const int sz=b>=0 && b<n && depth[b]>.0005?b:i;
        const double fx=absd(x)/dx,fz=absd(z)/dx,limit=strain*(fx+fz);
        const auto move=[&](const float* field,double delta){
            const double here=field[i];
            const double shear=fx*(field[sx]-here)+fz*(field[sz]-here);
            return here+delta+hi(-limit,lo(limit,shear));
        };
        nextAX[i]=move(ax,x);nextAZ[i]=move(az,z);
        nextBX[i]=move(bx,x);nextBZ[i]=move(bz,z);
    }
}

// Identical face order and hydrostatic reconstruction to ShallowWater.
// Preserve double precision, especially for almost dry cells.
extern "C" int integrate(int w,int n,double dt,double dx,
    double* bed,double* depth,double* u,double* v,double* c,double* next,
    double* qx,double* qz,double* mass,double* head,int surf){
    const double lambda=dt/dx,maxSpeed=.48/lambda,cap=lo(2.45,maxSpeed);
    constexpr double g=9.81;
    int limited=0;
    // Two independent cells per lane pair. Keep the order of every
    // face flux below. Rare capped pairs and odd tails use scalar code.
    int i=0;
    const v128_t limit=wasm_f64x2_splat(maxSpeed);
    while(i<n){
        if(i+1<n){
            const v128_t x=wasm_v128_load(u+i), z=wasm_v128_load(v+i);
            if(!surf || !wasm_v128_any_true(wasm_v128_or(
                wasm_f64x2_gt(wasm_f64x2_abs(x),limit),
                wasm_f64x2_gt(wasm_f64x2_abs(z),limit)))){
                const v128_t d=wasm_v128_load(depth+i);
                wasm_v128_store(head+i,wasm_f64x2_add(wasm_v128_load(bed+i),d));
                wasm_v128_store(next+i,d);
                wasm_v128_store(mass+i,wasm_f64x2_mul(d,wasm_v128_load(c+i)));
                wasm_v128_store(qx+i,wasm_f64x2_mul(d,x));
                wasm_v128_store(qz+i,wasm_f64x2_mul(d,z));
                i+=2;
                continue;
            }
        }
        const double d=depth[i];
        if(surf && (absd(u[i])>maxSpeed || absd(v[i])>maxSpeed)){
            const double scale=maxSpeed/hi(absd(u[i]),absd(v[i]));
            u[i]*=scale;v[i]*=scale;limited++;
        }
        head[i]=bed[i]+d;
        next[i]=d;mass[i]=d*c[i];qx[i]=d*u[i];qz[i]=d*v[i];
        i++;
    }
    // The open boundaries can force velocity or tracer even at zero depth.
    // Trim only pairs with all four fields exactly zero. Keep the full
    // pre-step head above for contact, foam and rise on the dry banks.
    struct Span {
        int first,end;
        void include(Span other) {
            if(other.first<first)first=other.first;
            if(other.end>end)end=other.end;
        }
    };
    constexpr int capacity=160; // The largest island basin has 140 rows.
    Span active[capacity];
    const int rows=w>0?n/w:0;
    const auto empty=[&](int at){
        const auto pair=[&](const double* p){return wasm_v128_load(p+at);};
        return !wasm_v128_any_true(wasm_v128_or(
            wasm_v128_or(pair(depth),pair(c)),wasm_v128_or(pair(u),pair(v))));
    };
    if(rows<=capacity){
        for(int row=0;row<rows;row++){
            const int base=row*w;
            int first=0,end=w;
            while(first+1<end && empty(base+first))first+=2;
            while(first+1<end && empty(base+end-2))end-=2;
            active[row]={first,first==w?0:end};
        }
    }
    // A taller grid simply runs the full sweep. No persistent mask or
    // previous-step bounds to invalidate on a reset, move or worker reply.
    const auto span=[&](int row){return rows<=capacity?active[row]:Span{0,w};};
    for(int axis=0;axis<2;axis++){
        const int offset=axis?w:1;
        const double* normal=axis?v:u;
        const double* tangent=axis?u:v;
        double* qn=axis?qz:qx;
        double* qt=axis?qx:qz;
        // Visit both faces of each active cell, including a dry neighbour
        // that can flood or reflect momentum. Keep the original face order.
        for(int row=0;row<rows-axis;row++){
            Span range=span(row);
            if(axis)range.include(span(row+1));
            else {
                if(range.first>0)--range.first;
                if(range.end==w)--range.end;
            }
            const int end=row*w+range.end;
            for(int a=row*w+range.first,b=a+offset;a<end;++a,++b){
                if(depth[a]+depth[b]==0)continue;
                if(a+1<end){
                    const Pair sill=larger(readPair(bed+a),readPair(bed+b));
                    const Pair l=readPair(head+a)-sill, r=readPair(head+b)-sill;
                    if(wasm_i64x2_all_true((v128_t)(smaller(l,r)>1e-6))){
                        const Pair ul=readPair(normal+a),ur=readPair(normal+b);
                        const Pair cl=root(g*l),cr=root(g*r),zero={0,0},limit={maxSpeed,maxSpeed};
                        Pair f,adv,lp,rp;
                        if(surf){
                            const Pair back=smaller(limit,larger(zero,larger(cl-ul,cr-ur)));
                            const Pair ahead=smaller(limit,larger(zero,larger(cr+ur,cl+ul)));
                            const Pair scale=lambda/(ahead+back);
                            const Pair fl=scale*ahead*l*(ul+back),fr=scale*back*r*(ur-ahead);
                            f=fl+fr;
                            adv=fl*ul+fr*ur;
                            const Pair pressure=.5*g*scale*(r*r-l*l);
                            lp=back*pressure;
                            rp=ahead*pressure;
                        }else{
                            const Pair s=smaller(limit,larger(magnitude(ul)+cl,magnitude(ur)+cr));
                            f=.5*lambda*(l*(ul+s)+r*(ur-s));
                            adv=.5*lambda*(l*ul*(ul+s)+r*ur*(ur-s));
                            lp=rp=.25*g*lambda*(r*r-l*l);
                        }
                        const auto donor=[&](const double* p) -> Pair {
                            return (Pair)wasm_v128_bitselect(wasm_v128_load(p+a),wasm_v128_load(p+b),
                                                             (v128_t)(f>=zero));
                        };
                        const Pair dye=f*donor(c),ft=f*donor(tangent);
                        fluxPair(next+a,next+b,f,f,axis);
                        fluxPair(mass+a,mass+b,dye,dye,axis);
                        fluxPair(qt+a,qt+b,ft,ft,axis);
                        fluxPair(qn+a,qn+b,adv+lp,adv-rp,axis);
                        ++a; ++b;
                        continue;
                    }
                }
                const double sill=hi(bed[a],bed[b]);
                const double l=hi(0,head[a]-sill),r=hi(0,head[b]-sill);
                const double ul=normal[a],ur=normal[b];
                if(l+r<=1e-6){
                    // Only a reflecting wall uses the unreconstructed speed.
                    if(ul>0)qn[a]-=lambda*ul*depth[a]*(ul+__builtin_sqrt(g*depth[a]));
                    if(ur<0)qn[b]-=lambda*ur*depth[b]*(__builtin_sqrt(g*depth[b])-ur);
                    continue;
                }
                const double cl=__builtin_sqrt(g*l),cr=__builtin_sqrt(g*r);
                double f,adv,leftPressure,rightPressure;
                if(surf){
                    // HLL signal bounds, including the dry-bed rarefaction.
                    const double back=lo(maxSpeed,hi(0,hi(l?cl-ul:2*cr-ur,r?cr-ur:0)));
                    const double ahead=lo(maxSpeed,hi(0,hi(r?cr+ur:2*cl+ul,l?cl+ul:0)));
                    const double scale=lambda/(ahead+back);
                    const double fromLeft=scale*ahead*l*(ul+back);
                    const double fromRight=scale*back*r*(ur-ahead);
                    f=fromLeft+fromRight;
                    adv=fromLeft*ul+fromRight*ur;
                    const double pressure=.5*g*scale*(r*r-l*l);
                    leftPressure=back*pressure;
                    rightPressure=ahead*pressure;
                }else{
                    const double s=lo(maxSpeed,hi(absd(ul)+cl,absd(ur)+cr));
                    f=.5*lambda*(l*(ul+s)+r*(ur-s));
                    adv=.5*lambda*(l*ul*(ul+s)+r*ur*(ur-s));
                    leftPressure=rightPressure=.25*g*lambda*(r*r-l*l);
                }
                const int donor=f>=0?a:b;
                const double ft=f*tangent[donor],dye=f*c[donor];
                next[a]-=f;next[b]+=f;mass[a]-=dye;mass[b]+=dye;qt[a]-=ft;qt[b]+=ft;
                qn[a]-=adv+leftPressure;qn[b]+=adv-rightPressure;
            }
        }
    }
    // Fluxes use the original depths, so only direct neighbours can
    // change during this substep. Recompute the spans on the next one.
    for(int row=0;row<rows;row++){
        Span range=span(row);
        if(range.first>0)--range.first;
        if(range.end<w)++range.end;
        if(row>0)range.include(span(row-1));
        if(row+1<rows)range.include(span(row+1));
        const int end=row*w+range.end;
        for(int i=row*w+range.first;i<end;i++){
            // Interior pairs share the constant drag law. Leave thin sheets,
            // dry cells and the speed limiter to the scalar path.
            if(i+1<end){
                const Pair d=readPair(next+i);
                if(wasm_i64x2_all_true((v128_t)(d>(surf?.055:1e-6)))){
                    const Pair a=readPair(qx+i)/d,b=readPair(qz+i)/d,vel=root(a*a+b*b);
                    const Pair floor={.002,.002},zero={0,0};
                    const Pair scale=1./(1.+dt*(.092+(.021*vel)/larger(floor,d)));
                    if(!wasm_v128_any_true((v128_t)(vel*scale>cap))){
                        wasm_v128_store(depth+i,(v128_t)d);
                        wasm_v128_store(c+i,(v128_t)larger(zero,readPair(mass+i)/d));
                        wasm_v128_store(u+i,(v128_t)(a*scale));
                        wasm_v128_store(v+i,(v128_t)(b*scale));
                        ++i;
                        continue;
                    }
                }
            }
            const double d=depth[i]=hi(0,next[i]);
            c[i]=d>0?hi(0,mass[i]/d):0;
            if(d<=1e-6){u[i]=v[i]=0;continue;}
            const double a=qx[i]/d,b=qz[i]/d,vel=__builtin_sqrt(a*a+b*b);
            double drag=.021;
            if(surf && d<.055 && bed[i]>-.08){
                const double rise=(d+bed[i]-head[i])/dt;
                drag-=.013*smooth(0,.045,rise)*(1-smooth(.018,.055,d));
            }
            double scale=1/(1+dt*(.092+(drag*vel)/hi(.002,d)));
            if(vel*scale>cap){scale=cap/vel;limited++;}
            u[i]=a*scale;v[i]=b*scale;
        }
    }
    return limited;
}

// The same retarded wave train as surf.js. JS computes the shared clock,
// angular frequencies and manual impulse once per call, including all trig.
// Beach inlets need only height. Specialize at compile time so the
// optimizer can discard the wind and wave derivatives in that loop.
template<bool full, bool cached = false>
static void sampleWaves(int count,const float* coeff,const Byte* train,const double* f,
                        double* dst,int stride,const double* pre=nullptr){
    const double t=f[0], length=f[20];
    constexpr int windBands=8, waveStride=14+2*windBands;
    // Packed by waveClock in surf.js and writeSetClock in sets.js.
    constexpr int manual=21+4*windBands+9;
    const double amplitude=f[manual+2];
    // The clock is shared by every survey cell. Arrange independent
    // height/rise lanes once, preserving the original carrier order and
    // each scalar product. Height-only inlets keep their scalar path.
    Pair sineClock[windBands], cosineClock[windBands];
    if(full)for(int i=0;i<windBands;i++){
        const double* wind=f+21+4*i;
        sineClock[i]=Pair{wind[0],wind[2]};
        cosineClock[i]=Pair{-wind[1],wind[3]};
    }
    for(int j=0;j<count;++j,coeff+=waveStride,dst+=stride){
        const double shape=coeff[11];
        const double* fixed=cached ? pre+8*j : nullptr;
        if(shape<0){
            dst[0]=0;
            if(full)dst[1]=dst[2]=0;
            continue;
        }
        double base=0,rate=0;
        for(int i=0;i<3;i++){
            base+=coeff[i]*f[9+i]-coeff[i+3]*f[12+i];
            rate-=(coeff[i]*f[12+i]+coeff[i+3]*f[9+i])*f[15+i];
        }
        const double tau=t-coeff[10]+f[18];
        const double m=coeff[12]*f[1]+coeff[13]*f[2],n=coeff[14]*f[3]+coeff[15]*f[4];
        double frac;
        auto pulse=[&](double tick){
            const double whole=__builtin_floor(tick);
            frac=tick-whole;
            const double index=whole>=0 && whole<length ? whole : whole-__builtin_floor(whole/length)*length;
            return train+4*int(index);
        };
        const double tick=(tau+.176*m+.058*n)*f[19];
        const Byte* b=pulse(tick);
        double gain=(.95+.22*m-.15*n)*(cached?fixed[0]:.89+.67*shape);
        const double incident=gain*(b[3]+frac*(b[7]-b[3]))/1024;
        const double lag=coeff[17]<=0 || coeff[16]<=-.079?0:
            coeff[17]*(1-smooth(.92*incident,1.14*incident+.005,coeff[16]-base));
        double held=0,heldRate=0;
        if(lag>0){
            held=b[1]+frac*(b[5]-b[1]);
            heldRate=b[2]+frac*(b[6]-b[2]);
            const double run=lo(1.8,lag);
            b=pulse(tick+run*(.53+.31*smooth(.038,.145,incident)-.145*run)*f[19]);
        }
        const double broad=(b[0]+frac*(b[4]-b[0])-128)/1024;
        double face=b[1]+frac*(b[5]-b[1]), slope=b[2]+frac*(b[6]-b[2]);
        if(held>face){
            const double tail=.92*smooth(0,.3,lag)*(cached?fixed[5]:1-smooth(.002,.105,coeff[16]))*smooth(0,12,held-face);
            face+=tail*(held-face);
            slope+=tail*(heldRate-slope);
        }
        const double lip=(face-128)/1024;
        const double stage=6*(shape-.929+incident-.1)+lag-2.5*base;
        const double climb=cached?fixed[1]:smooth(-.029,.091,coeff[16]);
        gain*=1+.12*smooth(-.24,.04,stage)-(.53-.38*climb)*smooth(.08,.73,stage);
        const double roll=gain*(broad+(lip-broad)*shape);
        double surge=0, spent=0, trainWeight=1, trainRate=0;
        const double age=tau+.067*m-f[manual];
        if(amplitude>0 && absd(age)<=5.1){
            const double broken=cached?fixed[3]:smooth(.3,1,shape);
            const double front=cached?fixed[4]:3.25-.75*shape;
            const double tail=4.36+.72*broken;
            // Replace a coincident small roller and its rise as in sets.js.
            const double extent=age<0?front:tail;
            const double phase=absd(age)/extent;
            if(phase<.86){
                const double p=hi(0,(phase-.52)/.34);
                const double load=smooth(0,.2,amplitude);
                const double keep=1-load*(1-p*p*(3-2*p));
                const double change=load*6*p*(1-p)*(age<0?-1:1)/(.34*extent);
                trainRate=change;
                trainWeight=keep;
            }
            const double q=.3+.1*broken;
            const double shoulder=.25*(5.1-front);
            const double width=age<0?front+shoulder/q:tail;
            const double u=age/width;
            const double pitch=cached?fixed[2]:smooth(.44,.81,shape)*(1-smooth(.87,1,shape));
            const double lead=q*front*.41*pitch;
            const double widthIn=q*front-lead,widthOut=q*tail+lead+shoulder;
            const double spread=.52*broken*widthOut;
            const double peak=1-spread/(widthIn+widthOut+spread);
            const double side=age< -lead?widthIn:widthOut+spread;
            const double v=(age+lead)/side;
            const double x=hi(0,1-v*v),y=hi(0,1-u*u);
            const double scale=(amplitude*(1-.42*broken)*(.88+.16*shape)*(.98+.109*n))/(1-q);
            rate+=scale*6*(q*u*y*y/width-peak*v*x*x/side);
            surge=scale*(peak*x*x*x-q*y*y*y);
            if(coeff[17]>0 && surge>.012){
                const double back=(age+coeff[17])/(tail*q);
                spent=smooth(.08,.68,back)*smooth(.012,.09,surge);
            }
        }
        rate+=gain*(slope-128)*trainWeight/140+roll*trainRate;
        const double swell=roll*trainWeight+surge;
        double level=base+swell;
        if(full){
            // Independent height and rise lanes, preserving the order
            // of accumulation across all eight directional carriers.
            Pair wave={level,rate};
            for(int i=0;i<windBands;i++){
                const int k=(i<2?6:14)+2*i;
                const double s=coeff[k],c=coeff[k+1];
                wave+=sineClock[i]*s+cosineClock[i]*c;
            }
            level=wave[0];rate=wave[1];
        }else for(int i=0;i<windBands;i++){
            const int k=(i<2?6:14)+2*i;
            const double s=coeff[k],c=coeff[k+1];
            const double* wind=f+21+4*i;
            level+=s*wind[0]-c*wind[1];
        }
        dst[0]=level;
        if(full){dst[1]=rate;dst[2]=swell;}
        if(dst[0]<0 && shape>.42 && coeff[16]<0){
            const double shelf=cached?fixed[6]:smooth(.42,.91,shape)*smooth(0,.055,-coeff[16]);
            const double depth=hi(.025,-coeff[16]);
            const double response=depth/(depth-shelf*dst[0]);
            dst[0]*=response;
            if(full){dst[1]*=response*response;dst[2]*=response;}
        }
        const double d=dst[0]-coeff[16];
        if(full && coeff[16]>0)dst[2]=lo(dst[2],hi(0,d));
        if(d>0 && coeff[16]>0){
            spent=hi(spent,.96*smooth(.05,.95,coeff[17])*(1-smooth(0,.1,surge)));
            const double loss=spent*(cached?fixed[7]:smooth(0,.06,coeff[16])),thin=.016/(.016+d);
            dst[0]=coeff[16]+d*(1-loss*(1-thin));
            if(full){dst[1]*=1-loss*(1-thin*thin);dst[2]*=1-loss*(1-thin);}
        }
    }
}

extern "C" void waves(int count,const float* coeff,const Byte* train,const double* f,
                      double* dst,int stride){
    if(stride==1)sampleWaves<false>(count,coeff,train,f,dst,1);
    else sampleWaves<true>(count,coeff,train,f,dst,stride);
}

// Reuse invariant, double-precision inlet coefficients for fixed basins.
// The original sampler remains the reference and serves roaming/worker calls.
extern "C" void prepareWaveStatic(int count, const float* coeff, double* out) {
    constexpr int stride = 30;
    for(int j=0;j<count;++j,coeff+=stride,out+=8){
        const double shape=coeff[11],bed=coeff[16];
        out[0]=.89+.67*shape;
        out[1]=smooth(-.029,.091,bed);
        out[2]=smooth(.44,.81,shape)*(1-smooth(.87,1,shape));
        out[3]=smooth(.3,1,shape);
        out[4]=3.25-.75*shape;
        out[5]=1-smooth(.002,.105,bed);
        out[6]=smooth(.42,.91,shape)*smooth(0,.055,-bed);
        out[7]=smooth(0,.06,bed);
    }
}
extern "C" void wavesCached(int count,const float* coeff,const Byte* train,const double* f,
                            double* dst,int stride,const double* fixed){
    if(stride==1)sampleWaves<false,true>(count,coeff,train,f,dst,1,fixed);
    else sampleWaves<true,true>(count,coeff,train,f,dst,stride,fixed);
}


// TidePool.packSurface. Work directly in the first three strips of the
// existing atlas. Foam trails below these rows still use their own clock.
static inline void pair(Byte* out, double value) {
    const int q = int(__builtin_floor(value + .5));
    out[0] = q >> 8;
    out[1] = q;
}
// Spring.surface: extend the waterline underneath a dry bank for
// interpolation, without placing any water or tracer in that cell.
extern "C" void springSurface(int w, int n, Byte* out, float* level, const float* start,
    const double* bed, const double* depth, const double* c, const float* foam) {
    for(int i=0; i<n; ++i, out+=4){
        if(depth[i]>.0002)level[i]=bed[i]+depth[i];
        else{
            double sum=0,weight=0;
            if(i>=w && i<n-w && i%w>0 && i%w<w-1){
                for(int row=i-w; row<=i+w; row+=w){
                    for(int j=row-1; j<=row+1; ++j){
                        if(depth[j]<=.001)continue;
                        const double a=lo(1,depth[j]*45);
                        weight+=a;
                        sum+=a*(bed[j]+depth[j]);
                    }
                }
            }
            level[i]=lo(bed[i]-.004,weight ? sum/weight : start[i]);
        }
        // Round the stored float, as used by gameplay and the survey.
        pair(out,lo(65535,hi(0,32768.+32768.*level[i])));
        out[2]=fractionByte(sat(c[i]));
        out[3]=fractionByte(sat(foam[i]));
    }
}

extern "C" void packSurface(int w, int h, Byte* out, const float* level,
    const double* depth, const double* c, const float* shear, const float* front,
    const double* u, const double* v, const Byte* solid, const float* film,
    const float* air, const float* crest, const float* rise, const float* breaking) {
    const int stride = 4*w;
    for(int y=0; y<h; ++y, out+=3*stride){
        for(int x=0; x<w; ++x){
            const int i=y*w+x;
            Byte* p = out+4*x;
            pair(p,lo(65535,hi(0,32768.+32768.*level[i])));
            const double f = film ? film[i] : 0;
            p[2] = fractionByte(f ? hi(c[i], f/(.18+.82*f)) : c[i]);
            p[3] = fractionByte(hi(front[i], film && !solid[i] ?
                air[i]*smooth(.0025,.012,depth[i]) : shear[i]));
            if(!film) continue;
            p+=stride;
            p[0]=fractionByte(sat(2.*crest[i]));
            int r=int(lo(65535,hi(0,32768.+16384.*rise[i]))+.5);
            p[1]=r>>8;
            p[2]=fractionByte(breaking[i]);
            p[3]=r;
            const double scale=12800.*smooth(.0005,.006,depth[i]);
            pair(p+stride,32768.+scale*u[i]);
            pair(p+stride+2,32768.+scale*v[i]);
        }
    }
}

// FoamBank.join, with the live order and newest-first bin chains intact.
// Liquid is exchanged immediately, so regrouping pairs changes the next
// contact. Only independent fields can be evaluated in parallel.
struct Parcel {
    double x, z, u, v, volume, liquid, level, height;
    double normal, shear, support, slopeX, slopeZ, ax, az, shade;
    int cell, link;
};
static_assert(sizeof(Parcel) == 17 * sizeof(double));

extern "C" void foamPairs(Parcel* parcels, int count, int* head, int pitch,
                          const Byte* solid, int width, int cells, double dt) {
    // Match Math.min/max, including the sign of zero in the flow limits.
    const auto min64 = [](double a, double b) { return __builtin_wasm_min_f64(a, b); };
    const auto max64 = [](double a, double b) { return __builtin_wasm_max_f64(a, b); };
    constexpr double reach = 0.068, packet = 0.000016;
    constexpr double kernel = 4 / (3.141592653589793 * reach * reach);
    for (int id = 0; id < count; ++id) {
        // Earlier entries alone are reachable from head. Accumulate the
        // current parcel locally until it joins its bin.
        Parcel& p = parcels[id];
        const int i = p.cell;
        if (i < 0) continue; // Still airborne.
        const int bin = p.link;
        const double volume = p.volume, level = p.level;
        const Pair velocity = readPair(&p.u), position = readPair(&p.x);
        Pair slopeSum = {}, acceleration = {}, strainSum = {};
        double height = p.height, liquid = p.liquid;
        double support = 0, shade = 0;
        for (int row = bin - pitch; row <= bin + pitch; row += pitch) {
            for (int k = row - 1; k <= row + 1; ++k) {
                for (int j = head[k]; j >= 0; j = parcels[j].link) {
                    Parcel& q = parcels[j];
                    // Both coordinates share one load, but keep the
                    // squared distance's original horizontal sum order.
                    const Pair offset = readPair(&q.x) - position;
                    const double x = offset[0], z = offset[1];
                    const Pair square = offset*offset;
                    const double d2 = square[0] + square[1];
                    if (d2 >= reach*reach || d2 < 1e-12) continue;
                    const int delta = __builtin_abs(i - q.cell);
                    if (delta > 1 && delta != width) {
                        const int a = i + (x > 0 ? 1 : -1), b = i + (z > 0 ? width : -width);
                        if ((unsigned(a) < unsigned(cells) && solid[a]) ||
                            (unsigned(b) < unsigned(cells) && solid[b])) continue;
                    }
                    const double d = __builtin_sqrt(d2), weight = 1 - d2/(reach*reach);
                    const double w = weight * weight * weight;
                    height += kernel * w * q.volume;
                    q.height += kernel * w * volume;
                    const double gradient = (6 * kernel * weight * weight)/(reach*reach);
                    // Both axes see the same contact, in the same order.
                    const Pair slopeDelta = gradient * offset;
                    slopeSum += slopeDelta * q.volume;
                    wasm_v128_store(&q.slopeX, (v128_t)(readPair(&q.slopeX) - slopeDelta * volume));
                    const Pair relative = readPair(&q.u) - velocity;
                    const Pair dot = relative * offset;
                    const double rate = w * (dot[0] + dot[1])/(d2 + 0.012*0.012);
                    // Independent strain components use one SIMD divide
                    // and one pair of updates; no change to contact order
                    // or to the exact scalar numerator operations.
                    const Pair strain = Pair{rate*(square[0]-square[1]), rate*2*x*z}/d2;
                    strainSum += strain;
                    wasm_v128_store(&q.normal, (v128_t)(readPair(&q.normal)+strain));
                    support += w;
                    q.support += w;
                    const double overlap = d-0.029;
                    // Repulsion has no liquid-spring contribution. On
                    // crowded caps avoid both ratios whose exact term is
                    // zero, preserving the scalar addition's value.
                    const double force = overlap < 0
                        ? w * (overlap*155)
                        : w * (min64(0.014, overlap)*min64(liquid/volume, q.liquid/q.volume)*520);
                    const double mass = (volume*q.volume)/(volume+q.volume);
                    const Pair impulse = mass * (force * offset / d + 5*w * relative);
                    acceleration += impulse / volume;
                    wasm_v128_store(&q.ax, (v128_t)(readPair(&q.ax) - impulse / q.volume));
                    const double rise = level-q.level;
                    const double flow = dt*w*9.81*rise*packet/reach;
                    // Evaluate both directions of FoamBank.join together.
                    // Each donor is limited by the other parcel's free space.
                    // Keep IEEE min/max (including signed zero), then commit
                    // immediately so the next neighbour sees both new levels.
                    const Pair donors = {liquid, q.liquid};
                    const Pair space = Pair{0.4*packet, 0.4*packet} - Pair{q.liquid, liquid};
                    const Pair allowed = (Pair)wasm_f64x2_min((v128_t)donors,
                        wasm_f64x2_max(wasm_f64x2_splat(0), (v128_t)space));
                    const double transfer = max64(-allowed[1], min64(allowed[0], flow));
                    liquid -= transfer;
                    q.liquid += transfer;
                    const double slope = max64(-1, min64(1, rise/d));
                    shade += w * max64(0, -slope);
                    q.shade += w * max64(0, slope);
                }
            }
        }
        p.link = head[bin];
        p.height = height;
        p.liquid = liquid;
        wasm_v128_store(&p.normal, (v128_t)strainSum);
        p.support = support;
        p.shade = shade;
        wasm_v128_store(&p.slopeX, (v128_t)slopeSum);
        wasm_v128_store(&p.ax, (v128_t)acceleration);
        head[bin] = id;
    }
}

// FoamDrift.shape. Promote both samples before subtraction. As in JS,
// round only on each Float32Array store, including between neighbours.
static inline bool limitEdge(float* x, float* z, int i, int j, double limit, double squared) {
    double a = (double)x[i] - (double)x[j];
    double b = (double)z[i] - (double)z[j];
    double length2 = a * a + b * b;
    if (length2 <= squared) return false;
    double fraction = 0.5 * (1 - limit / __builtin_sqrt(length2));
    x[i] -= fraction * a;
    z[i] -= fraction * b;
    x[j] += fraction * a;
    z[j] += fraction * b;
    return true;
}

extern "C" void shapePaths(int w, int n, double dx, const double* depth,
                           float* ax, float* az, float* bx, float* bz,
                           int passes, int reverse) {
    const double limit = 0.32 * dx;
    const double squared = limit * limit;

    // Independent rows can finish their horizontal sweeps before
    // moving to the next row. Once a pass makes no corrections, the
    // reverse pass would see exactly the same pairs, in reverse order.
    for (int row = 0; row < n; row += w) {
        for (int pass = 0; pass < passes; ++pass) {
            const int sign = ((pass + reverse) & 1) ? -1 : 1;
            const int first = sign > 0 ? row+1 : row+w-1;
            const int end = sign > 0 ? row+w : row;
            bool changed = false;
            for (int i = first; i != end; i += sign) {
                if (depth[i] <= 0.0005 || depth[i-1] <= 0.0005) continue;
                changed |= limitEdge(ax, az, i, i-1, limit, squared);
                changed |= limitEdge(bx, bz, i, i-1, limit, squared);
            }
            if (!changed) break;
        }
    }
    // Columns are independent too. Visit adjacent columns together
    // for contiguous reads, retaining the original order within each.
    const int block = passes == 1 ? w : 8;
    for (int col = 0; col < w; col += block) {
        const int width = w-col < block ? w-col : block;
        for (int pass = 0; pass < passes; ++pass) {
            const int sign = ((pass + reverse) & 1) ? -1 : 1;
            bool changed = false;
            for (int row = sign > 0 ? w : n-w; row >= w && row < n; row += sign*w) {
                for (int i = row+col; i < row+col+width; ++i) {
                    if (depth[i] <= 0.0005 || depth[i-w] <= 0.0005) continue;
                    changed |= limitEdge(ax, az, i, i-w, limit, squared);
                    changed |= limitEdge(bx, bz, i, i-w, limit, squared);
                }
            }
            if (!changed) break;
        }
    }
}

// Write the same two RGBA8 planes as FoamDrift.write. Round after
// converting metres to the atlas range. Clamp before the integer cast.
static inline void pathOffset(Byte* out, double metres) {
    const double value = hi(0, lo(65535, 32768 + 16384 * metres));
    const int floor = (int)value;
    const int bits = floor + (value - floor >= 0.5);
    out[0] = bits >> 8;
    out[1] = bits & 255;
}

extern "C" void packPaths(int w, int h, Byte* out, const double* depth,
                          const double* u, const double* v, const Byte* solid,
                          const float* ax, const float* az, const float* bx, const float* bz) {
    const int n = w*h;
    const int steps[4] = {-1, 1, -w, w};
    for (int row = 0; row < h; ++row) {
        for (int col = 0; col < w; ++col) {
            const int i = row*w + col;
            double x0 = ax[i], z0 = az[i], x1 = bx[i], z1 = bz[i];
            if (depth[i] <= 0.0005 && !solid[i]) {
                // One texel of padding at the wet edge. Match the face
                // order and incoming velocity weights of the JS solver.
                x0 = z0 = x1 = z1 = 0;
                double sum = 0;
                for (int face = 0; face < 4; ++face) {
                    if ((!face && !col) || (face == 1 && col == w-1)) continue;
                    const int k = i + steps[face];
                    if (k < 0 || k >= n || depth[k] <= 0.0005 || solid[k]) continue;
                    const double toward = (face < 2 ? u[k] : v[k]) * (face & 1 ? -1 : 1);
                    const double weight = hi(0.08, toward);
                    x0 += weight*ax[k];
                    z0 += weight*az[k];
                    x1 += weight*bx[k];
                    z1 += weight*bz[k];
                    sum += weight;
                }
                const double scale = sum ? 1/sum : 0;
                x0 *= scale;
                z0 *= scale;
                x1 *= scale;
                z1 *= scale;
            }
            pathOffset(out + 4*i, x0);
            pathOffset(out + 4*i + 2, z0);
            pathOffset(out + 4*(i+n), x1);
            pathOffset(out + 4*(i+n) + 2, z1);
        }
    }
}
