const gallery = document.querySelector('#gallery')
const photos = [...document.querySelectorAll('[data-photo]')]
const image = gallery.querySelector('img')
const caption = gallery.querySelector('span')
const [close, previous, next] = gallery.querySelectorAll('button')
let index = 0

function show(position) {
  index = (position + photos.length) % photos.length
  const link = photos[index]
  image.src = link.href
  image.alt = link.querySelector('img').alt
  caption.textContent = `${index + 1} / ${photos.length} · ${link.dataset.photo}`
}

photos.forEach((link, position) => {
  link.setAttribute('aria-haspopup', 'dialog')
  link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    show(position)
    gallery.showModal()
  })
})
close.onclick = () => gallery.close()
previous.onclick = () => show(index - 1)
next.onclick = () => show(index + 1)
gallery.onclick = event => {
  if (event.target === gallery) gallery.close()
}
gallery.onkeydown = event => {
  if (event.key === 'ArrowLeft') show(index - 1)
  if (event.key === 'ArrowRight') show(index + 1)
}

let start
image.ontouchstart = event => {
  start = event.touches.length === 1 ? event.touches[0] : null
}
image.ontouchend = event => {
  if (!start) return
  const end = event.changedTouches[0]
  const dx = end.clientX - start.clientX
  const dy = end.clientY - start.clientY
  start = null
  if (Math.abs(dx) > Math.max(45, Math.abs(dy))) show(index + (dx < 0 ? 1 : -1))
}
