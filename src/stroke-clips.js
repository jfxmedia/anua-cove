import * as T from 'three'

// Sample on unparented targets, never directly on the skin. AnimationMixer
// skips unchanged bindings, but walking and treading overwrite them each tick.
// Keeping these targets off-scene also avoids a second rendered skeleton.
export function strokeClips(joints, clips) {
  if (!clips) return null
  const root = new T.Group()
  const pairs = []
  for (const track of clips[0].tracks) {
    const target = new T.Object3D()
    target.name = track.name.split('.')[0]
    root.add(target)
    pairs.push([joints[target.name].quaternion, target.quaternion])
  }
  const mixer = new T.AnimationMixer(root)
  function action(name) {
    const action = mixer.clipAction(T.AnimationClip.findByName(clips, name))
    action.paused = true
    return action.play()
  }
  const surface = action('Surface')
  const dive = action('Dive')
  return (phase, depth, strength) => {
    // Absolute phase follows the same pull and kick as the wake solver.
    // In particular pausing, sprinting and diving cannot advance a second clock.
    surface.time = phase * surface.getClip().duration
    dive.time = phase * dive.getClip().duration
    surface.weight = 1 - depth
    dive.weight = depth
    mixer.update(0)
    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i]
      pair[0].slerp(pair[1], strength)
    }
  }
}
