// #region register-minimal-app
export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'hello-notes',
    name: 'Hello Notes',
    nameKey: 'apps.helloNotes.name',
    icon: 'i-lucide-notebook-pen',
    color: 'emerald',
    component: 'AppsHelloNotesApp',
    defaultWidth: 680,
    defaultHeight: 480,
    category: 'utility'
  })
})
// #endregion register-minimal-app
