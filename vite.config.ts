import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { createHash } from 'node:crypto'
function offline(): Plugin {
  return {
    name: 'offline-shell',
    generateBundle(_, bundle) {
      const files = [
        './icon-192.png',
        './icon-512.png',
        './apple-touch-icon.png',
        './manifest.webmanifest',
        ...Object.keys(bundle)
          .filter((name) => /\.(js|css)$/.test(name))
          .map((name) => './' + name),
      ]
      const entry = Object.values(bundle).find(
        (file) => file.type === 'chunk' && file.isEntry,
      )
      if (!entry) throw Error('Missing application entry chunk')
      const version = createHash('sha256')
        .update(JSON.stringify(files))
        .digest('hex')
        .slice(0, 12)
      const sw = `const CACHE='bytovka-shell-${version}';
const SHELL=${JSON.stringify(files)};
const ENTRY=${JSON.stringify(entry.fileName)};
const scope=self.registration.scope;
const indexUrl=new URL('index.html',scope).href;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const url=new URL(indexUrl);
    url.searchParams.set('build','${version}');
    const html=await fetch(url,{cache:'reload'});
    if (!html.ok || !(await html.clone().text()).includes(ENTRY)) {
      throw Error('The deployment is still updating');
    }
    const cache=await caches.open(CACHE);
    await cache.addAll(SHELL.map(path => new Request(new URL(path,scope),{cache:'reload'})));
    await cache.put(indexUrl,html);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    for (const name of await caches.keys()) {
      if (/^bytovka-(?:shell-)?[a-f0-9]{12}$/.test(name) && name!==CACHE) await caches.delete(name);
    }
  })());
});
self.addEventListener('fetch', event => {
  const request=event.request;
  if (request.method!=='GET' || !request.url.startsWith(scope)) return;
  if (request.mode==='navigate') {
    event.respondWith(caches.open(CACHE).then(async cache =>
      (await cache.match(indexUrl)) || fetch(request,{cache:'reload'})));
  } else if (SHELL.some(path => new URL(path,scope).href===request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache =>
      (await cache.match(request)) || fetch(request)));
  }
});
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
