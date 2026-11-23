import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { createHash } from 'node:crypto'
function offline(): Plugin {
  return {
    name: 'offline-shell',
    generateBundle(_, bundle) {
      const files = [
        './',
        './index.html',
        './icon-192.png',
        './manifest.webmanifest',
        ...Object.keys(bundle)
          .filter((k) => /\.(js|css)$/.test(k))
          .map((k) => './' + k),
      ]
      const version = createHash('sha256')
        .update(JSON.stringify(files))
        .digest('hex')
        .slice(0, 12)
      const sw = `const CACHE='bytovka-${version}';const SHELL=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL))));
self.addEventListener('activate',e=>e.waitUntil(Promise.all([self.clients.claim(),caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('bytovka-')&&k!==CACHE).map(k=>caches.delete(k))))])));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||!u.href.startsWith(self.registration.scope))return;
 if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));else if(SHELL.some(p=>new URL(p,self.registration.scope).pathname===u.pathname))e.respondWith(caches.open(CACHE).then(async c=>(await c.match(e.request))||fetch(e.request)))});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch{}e.waitUntil(self.registration.showNotification(d.title||'Бытовка',{body:d.body||'Пора проверить дела',icon:'./icon-192.png',tag:d.tag||'house',data:{screen:'tasks',task:d.task||''}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();let target=new URL('./',self.registration.scope);target.hash=e.notification.data?.task?'tasks/'+encodeURIComponent(e.notification.data.task):'tasks';e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(async ws=>{const w=ws.find(x=>x.url.startsWith(self.registration.scope));if(w){await w.navigate(target.href);return w.focus()}return clients.openWindow(target.href)}))});`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
    },
  }
}
export default defineConfig({
  base: './',
  plugins: [offline()],
  build: {
    rollupOptions: {
      output: { manualChunks: { supabase: ['@supabase/supabase-js'] } },
    },
  },
})
