// Lit le son partagé (voir partagerSon dans hub.js) et le rend par blocs de 1024 échantillons : [gauche, droite].
registerProcessor("capteur", class extends AudioWorkletProcessor {
  n = 0; bloc = [new Float32Array(1024), new Float32Array(1024)];
  process([son]) {
    if (!son.length) return true;
    this.bloc[0].set(son[0], this.n); this.bloc[1].set(son[1] ?? son[0], this.n); this.n += son[0].length;
    if (this.n >= 1024) { this.port.postMessage(this.bloc, this.bloc.map((b) => b.buffer)); this.bloc = [new Float32Array(1024), new Float32Array(1024)]; this.n = 0; }
    return true;
  }
});
