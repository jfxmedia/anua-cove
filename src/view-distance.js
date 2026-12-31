// From the outer headland the far western silhouettes can be over 900 m
// away. The same projection is used to warm and draw the island.
export const islandFar = 1100

// Keep the original eight-bit depth precision through the full contact
// and tree transitions. Compress only the distant band above 127 metres.
// At 1100 m the result still fits in the normalized history attachment.
export const fieldDepthGLSL = `
float fieldDepth(float metres){
 float d=log2(1.+metres);
 return .11*d-.04*max(d-7.,0.);
}
`
