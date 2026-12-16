// Re-export the repository's credited CC0 swatches for the UE texture importer.
import sharp from 'sharp'
import {fileURLToPath} from 'node:url'
for (const name of ['sand', 'bark']) {
  const src = fileURLToPath(new URL('../../public/assets/' + name + '.webp', import.meta.url))
  const dst = fileURLToPath(new URL('./' + name + '.jpg', import.meta.url))
  await sharp(src).removeAlpha().jpeg({quality: 96, chromaSubsampling: '4:4:4'}).toFile(dst)
}
