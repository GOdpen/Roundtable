import { createApp } from 'vue'
import { store } from './store'
import App from './App.vue'
import './styles/base.css'
import './styles/chat.css'
import './styles/tools.css'
import './styles/workbench.css'
createApp(App).mount('#app')
void store.init()
