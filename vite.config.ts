import { defineConfig } from 'vite';

export default defineConfig({
  // Relativ bas: fungerar på GitHub Pages oavsett vad repot heter.
  base: './',
  // three är en enda stor modul, så standardgränsen på 500 kB varnar i onödan.
  build: { chunkSizeWarningLimit: 1000 },
});
