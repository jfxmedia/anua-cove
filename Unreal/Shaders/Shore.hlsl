// Shared by water displacement, optical shading and the wet sand.
// Positions are metres, still sea level is zero. +Y points offshore.
struct AnuaShore
{
    float strand(float x)
    {
        return 1.35*sin(0.117*x) + 0.34*sin(0.39*x+0.6);
    }

    float hash(float2 p)
    {
        float3 h = frac(p.xyx * float3(.1031,.1030,.0973));
        h += dot(h, h.yzx+33.33);
        return frac((h.x+h.y)*h.z);
    }

    float noise(float2 p)
    {
        float2 i = floor(p);
        float2 f = frac(p);
        f = f*f*(3.0-2.0*f);
        return lerp(lerp(hash(i),hash(i+float2(1,0)),f.x),
                    lerp(hash(i+float2(0,1)),hash(i+1),f.x),f.y);
    }

    // Incoming phase accelerates with depth. A long set modulates whether a
    // crest spills. As the bore spends its energy, the uprush spreads thin.
    float3 swell(float2 p, float seconds)
    {
        float d = p.y-strand(p.x);
        float fan = smoothstep(0.0,23.0,d);
        float incoming = .30*d + 3.04*(1.-exp(-max(d,0.)/8.)) + .38*min(d,0.);
        // A free crest crossing dry sand leaves isolated pools that pop out of existence.
        // Spread it into a shallower sheet with a gentle phase gradient at the edge.
        float offshore = smoothstep(1.45,5.25,d);
        float travel = lerp(.085*d-.35, incoming, offshore);
        float phase = 1.32*seconds + travel + .12*p.x + .18*sin(.72*p.x+seconds*.38)
                      + fan*.30*strand(p.x);
        float set = .61 + .24*sin(.33*seconds+.12*p.x) + .15*cos(.16*seconds-.21*p.x);
        float shoal = 1.0-smoothstep(1.,9.,d);
        float a = lerp(.082+.05*set, .16+.17*set, offshore);
        float crest = cos(phase);
        float roll = crest + .20*shoal*cos(2.*phase-.32) + .07*shoal*cos(3.*phase-.8);
        float chop = .055*sin(.79*p.y-.46*p.x+2.07*seconds)
                   + .023*sin(1.66*p.y+.76*p.x+3.9*seconds);
        float ripple = .015*sin(2.85*p.y-.81*p.x+4.2*seconds);
        float sheet = .006*sin(3.2*p.x+.81*p.y+2.6*seconds);
        float height = a*roll + lerp(sheet, chop*lerp(.38,1.,fan)+ripple, offshore);
        // Estimate recent aeration independently from deep water or resting shallows.
        float breaking = smoothstep(.39,.96,set) * (1.-smoothstep(2.,6.6,d));
        return float3(height, phase, breaking);
    }

    // Gap between adjacent Voronoi cells, used for small openings in foam.
    float lace(float2 p)
    {
        float2 base = floor(p);
        float2 f = frac(p);
        float a=4., b=4.;
        [unroll] for(int v=-1;v<=1;v++)
        [unroll] for(int u=-1;u<=1;u++)
        {
            float2 cell = float2(u,v);
            float2 r = cell + .12 + .76*float2(hash(base+cell), hash(base+cell+43.1))-f;
            float ds = dot(r,r);
            b = min(b,max(ds,a));
            a = min(a,ds);
        }
        return sqrt(b)-sqrt(a);
    }
};
AnuaShore shore;
float2 p = Cm.xy * .01;
float d = p.y-shore.strand(p.x);
float3 sw = shore.swell(p, Seconds);
