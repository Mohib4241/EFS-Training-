/**
 * Remembers every GPU resource a scene creates so that leaving a machine can free all of it, exactly once.
 * Track an Object3D to track its geometries, materials and textures too. Objects added to a tracked group
 * later must be tracked again. disposeAll() is safe to call twice.
 */
const isTexture = (value) => Boolean(value && value.isTexture);

function texturesOf(material) {
  const found = Object.values(material).filter(isTexture);
  if (material.uniforms) {
    Object.values(material.uniforms).forEach((uniform) => {
      if (isTexture(uniform?.value)) {
        found.push(uniform.value);
      }
    });
  }
  return found;
}

export default class ResourceTracker {
  #sets = {
    geometries: new Set(), materials: new Set(), textures: new Set(), objects: new Set(), disposables: new Set(),
  };
  #disposed = new WeakSet();
  #disposedCount = 0;
  #closed = false;

  get closed() {
    return this.#closed;
  }

  /** Track anything Three.js can free. Returns the same value, so it can wrap a constructor call. */
  track(resource) {
    if (resource === null || resource === undefined) {
      return resource;
    }
    if (typeof resource !== 'object') {
      throw new TypeError('ResourceTracker can only track objects');
    }
    this.#register(resource);
    if (this.#closed) {
      this.disposeAll();
    }
    return resource;
  }

  #register(resource) {
    if (resource.isObject3D) {
      this.#sets.objects.add(resource);
      resource.traverse((node) => {
        if (node.geometry) {
          this.#sets.geometries.add(node.geometry);
        }
        [node.material].flat().filter(Boolean).forEach((material) => this.#register(material));
      });
    } else if (resource.isBufferGeometry) {
      this.#sets.geometries.add(resource);
    } else if (resource.isMaterial) {
      this.#sets.materials.add(resource);
      texturesOf(resource).forEach((texture) => this.#sets.textures.add(texture));
    } else if (isTexture(resource)) {
      this.#sets.textures.add(resource);
    } else if (typeof resource.dispose === 'function') {
      this.#sets.disposables.add(resource);
    } else {
      throw new TypeError('ResourceTracker cannot track this value');
    }
  }

  #disposeOne(resource) {
    if (this.#disposed.has(resource)) {
      return;
    }
    this.#disposed.add(resource);
    try {
      if (resource.isObject3D) {
        resource.removeFromParent();
      } else {
        resource.dispose();
      }
      this.#disposedCount += 1;
    } catch (error) {
      console.error('Dispose failed', error);
    }
  }

  /** Free one resource now and stop tracking it. */
  release(resource) {
    Object.values(this.#sets).forEach((set) => {
      if (set.delete(resource)) {
        this.#disposeOne(resource);
      }
    });
  }

  /** Free everything tracked: objects leave their parents, then geometries, materials, textures and the rest. */
  disposeAll() {
    this.#closed = true;
    ['objects', 'geometries', 'materials', 'textures', 'disposables'].forEach((key) => {
      const set = this.#sets[key];
      [...set].forEach((resource) => this.#disposeOne(resource));
      set.clear();
    });
  }

  /** Live (not yet freed) counts, plus how many resources have been freed so far. */
  counts() {
    const live = Object.fromEntries(Object.entries(this.#sets).map(([key, set]) => [key, set.size]));
    return { ...live, disposed: this.#disposedCount };
  }
}
