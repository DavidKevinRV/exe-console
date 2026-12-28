import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { applyUi } from './lib/ui.svelte.js'

applyUi() // antes de pintar: sin destello oscuro en modo claro

mount(App, { target: document.getElementById('app') })
