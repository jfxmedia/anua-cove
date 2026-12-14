// Source rectangles in the original epiphyte atlas. +V follows growth.
// Each cell contains its own gutter for bilinear and mip filtering.
export const atlasSize = 2048
export const plates = {
  mature: [0, 0, 512, 1024],
  young: [512, 0, 512, 1024],
  maidenhair: [1024, 0, 512, 1024],
  spike: [1536, 0, 512, 1024],
  strap: [0, 1024, 256, 1024],
  air: [256, 1024, 256, 1024],
  bract: [512, 1024, 512, 1024],
  coin: [1024, 1024, 512, 512],
  moss: [1024, 1536, 512, 512],
  fallen: [1536, 1024, 512, 1024],
}
