// A river wake carries submerged air before it breaks into a bright film.
// Reuse only the advected, broadband red fields. The cell-edge and distance
// channels are for persistent beach lace, not a freshwater pressure front.
export const streamAirGLSL = `
float streamAir(float wakeAir,float churn,float rolling,float column,float broad,float fine,float turn){
 float wet=smoothstep(.002,.026,column);
 float rise=smoothstep(.03,.54,churn+.23*turn);
 float burst=smoothstep(.06,.64,wakeAir)*rise;
 float fold=smoothstep(.32,.71,.62*broad+.38*fine+.09*turn);
 float streak=smoothstep(.37,.69,.73*fine+.27*broad);
 float packedAir=max(burst,rolling);
 float milky=wakeAir*(.046+.14*fold);
 float froth=packedAir*(.13+.51*fold+.28*streak);
 return wet*min(.90,milky+froth);
}
`
