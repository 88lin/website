import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import App from './App'
import { splitPath } from './router'
import './styles/index.css'

const el = document.getElementById('root')
if (el) {
  const [base, currentRoute] = splitPath(window.location.pathname)
  const assetBase = new URL(base, window.location.origin)
  // 图标和 manifest 在入口 HTML 中是相对地址，启动后固定到部署根，避免切路由时重新解析。
  for (const link of document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')) {
    const href = link.getAttribute('href')
    if (href) link.href = new URL(href.replace(/^(?:\.{1,2}\/)+/, ''), assetBase).href
  }
  const tree = (
    <StrictMode>
      <App />
    </StrictMode>
  )
  // SPA fallback 可能把首页 HTML 发给错误地址；只有正文与当前路由一致才水合。
  // 否则直接渲染缺失态，避免水合错误及首页元数据残留。
  if (el.firstElementChild && el.dataset.route === currentRoute) hydrateRoot(el, tree)
  else createRoot(el).render(tree)
}
