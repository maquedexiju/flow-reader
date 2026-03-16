// 清理 Service Worker 缓存的脚本
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(function(registrations) {
    registrations.forEach(function(registration) {
      registration.unregister();
      console.log('Service Worker unregistered');
    });
  });
  
  caches.keys().then(function(names) {
    names.forEach(function(name) {
      caches.delete(name);
      console.log('Cache deleted:', name);
    });
  });
}
