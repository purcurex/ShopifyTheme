/* global fetch, customElements, HTMLElement, DOMParser, IntersectionObserver, localStorage */
(function () {
  'use strict';

  const routes = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
  const config = window.Purcurex || {};
  const strings = config.strings || {};
  const cartUrl = (config.routes && config.routes.cart) || (routes + 'cart');
  const t = (key, fallback) => strings[key] || fallback;

  function announce(message) {
    const region = document.getElementById('cart-live-region');
    if (region) region.textContent = message;
  }

  function updateCartCount(count) {
    document.querySelectorAll('[data-cart-count]').forEach((el) => {
      el.textContent = count;
      el.toggleAttribute('hidden', count === 0);
    });
  }

  function escapeHTML(value) {
    const div = document.createElement('div');
    div.textContent = value == null ? '' : String(value);
    return div.innerHTML;
  }

  async function getCart() {
    const res = await fetch(routes + 'cart.js', { headers: { Accept: 'application/json' } });
    return res.json();
  }

  class QuantityInput extends HTMLElement {
    constructor() {
      super();
      this.input = this.querySelector('input');
      this.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button || !this.input) return;
        event.preventDefault();
        const step = button.name === 'plus' ? 1 : -1;
        const min = parseInt(this.input.min || '1', 10);
        const max = this.input.max ? parseInt(this.input.max, 10) : Infinity;
        const next = (parseInt(this.input.value, 10) || min) + step;
        this.input.value = Math.max(min, Math.min(max, next));
        this.input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
  }
  customElements.define('quantity-input', QuantityInput);

  class MediaGallery extends HTMLElement {
    constructor() {
      super();
      this.addEventListener('click', (event) => {
        const thumb = event.target.closest('[data-target-media]');
        if (thumb) this.setActiveMedia(thumb.dataset.targetMedia);
      });
    }

    setActiveMedia(id) {
      this.querySelectorAll('[data-media-id]').forEach((media) => {
        media.classList.toggle('is-active', media.dataset.mediaId === String(id));
      });
      this.querySelectorAll('[data-target-media]').forEach((thumb) => {
        thumb.classList.toggle('is-active', thumb.dataset.targetMedia === String(id));
      });
    }
  }
  customElements.define('media-gallery', MediaGallery);

  class VariantSelects extends HTMLElement {
    constructor() {
      super();
      const data = this.querySelector('[data-variant-data]');
      this.variants = data ? JSON.parse(data.textContent) : [];
      this.section = this.dataset.section;
      this.addEventListener('change', () => this.onChange());
    }

    onChange() {
      const selected = Array.from(this.querySelectorAll('input[type="radio"]:checked')).map((input) => input.value);
      const match = this.variants.find((variant) => selected.every((value, index) => variant.options[index] === value));
      const form = document.getElementById('product-form-' + this.section);
      const idInput = form && form.querySelector('[data-variant-id]');
      const addButton = form && form.querySelector('[data-add-to-cart]');
      const addText = form && form.querySelector('[data-add-to-cart-text]');

      if (!match) {
        if (addButton) addButton.setAttribute('disabled', 'disabled');
        if (addText) addText.textContent = t('unavailable', 'Unavailable');
        return;
      }

      if (idInput) idInput.value = match.id;
      if (addButton) addButton.toggleAttribute('disabled', !match.available);
      if (addText) addText.textContent = match.available ? t('addToCart', 'Add to cart') : t('soldOut', 'Sold out');
      if (this.dataset.url) window.history.replaceState({}, '', this.dataset.url + '?variant=' + match.id);

      const gallery = document.querySelector('[data-section-id="' + this.section + '"] media-gallery');
      if (gallery && match.featured_media) gallery.setActiveMedia(match.featured_media.id);
    }
  }
  customElements.define('variant-selects', VariantSelects);

  class ProductForm extends HTMLElement {
    constructor() {
      super();
      this.form = this.querySelector('form');
      if (this.form) this.form.addEventListener('submit', (event) => this.onSubmit(event));
    }

    async onSubmit(event) {
      if (event.submitter && event.submitter.name !== 'add') return;
      event.preventDefault();
      const button = this.form.querySelector('[type="submit"]');
      if (button) button.setAttribute('aria-busy', 'true');

      try {
        const res = await fetch(routes + 'cart/add.js', {
          method: 'POST',
          headers: { Accept: 'application/json' },
          body: new FormData(this.form),
        });
        const item = await res.json();
        if (!res.ok) throw new Error(item.description || t('addToCartError', 'Could not add to cart.'));

        const cart = await getCart();
        updateCartCount(cart.item_count);
        announce(t('productAdded', '[product] added to cart.').replace('[product]', item.product_title || this.dataset.productTitle || 'Item'));
        if (this.dataset.redirectToCart === 'true') window.location.href = cartUrl;
      } catch (error) {
        announce(error.message || t('addToCartUnavailable', 'There was an error adding to cart.'));
      } finally {
        if (button) button.removeAttribute('aria-busy');
      }
    }
  }
  customElements.define('product-form', ProductForm);

  class CartItems extends HTMLElement {
    constructor() {
      super();
      this.addEventListener('change', (event) => {
        const input = event.target.closest('[data-quantity-input]');
        const row = input && input.closest('[data-index]');
        if (row) this.change(row.dataset.index, input.value);
      });
      this.addEventListener('click', (event) => {
        const remove = event.target.closest('[data-cart-remove]');
        if (!remove) return;
        event.preventDefault();
        this.change(remove.dataset.cartRemove, 0);
      });
    }

    async change(line, quantity) {
      try {
        const res = await fetch(routes + 'cart/change.js', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ line: parseInt(line, 10), quantity: parseInt(quantity, 10) }),
        });
        const cart = await res.json();
        updateCartCount(cart.item_count);
        announce(t('cartUpdated', 'Cart updated.'));
        window.location.reload();
      } catch (error) {
        announce(t('addToCartUnavailable', 'There was an error adding to cart.'));
      }
    }
  }
  customElements.define('cart-items', CartItems);

  class PredictiveSearch extends HTMLElement {
    constructor() {
      super();
      this.input = this.querySelector('[data-predictive-input]');
      this.results = this.querySelector('[data-predictive-results]');
      this.root = this.dataset.root || routes;
      this.timer = null;
      if (!this.input || !this.results) return;
      this.input.addEventListener('input', () => this.onInput());
      this.addEventListener('focusout', () => setTimeout(() => this.closeIfBlurred(), 150));
    }

    onInput() {
      const term = this.input.value.trim();
      clearTimeout(this.timer);
      if (term.length < 2) {
        this.close();
        return;
      }
      this.timer = setTimeout(() => this.search(term), 220);
    }

    async search(term) {
      const url = this.root + 'search/suggest?q=' + encodeURIComponent(term) +
        '&section_id=predictive-search&resources[type]=product,collection,page,query&resources[limit]=6';
      try {
        const res = await fetch(url);
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const fresh = doc.querySelector('#predictive-search-results');
        this.results.innerHTML = fresh ? fresh.outerHTML : '';
        this.input.setAttribute('aria-expanded', fresh ? 'true' : 'false');
      } catch (error) {
        this.close();
      }
    }

    closeIfBlurred() {
      if (!this.contains(document.activeElement)) this.close();
    }

    close() {
      this.results.innerHTML = '';
      this.input.setAttribute('aria-expanded', 'false');
    }
  }
  customElements.define('predictive-search', PredictiveSearch);

  class FacetFilters extends HTMLElement {
    constructor() {
      super();
      const form = this.querySelector('.facets__form');
      if (!form) return;
      form.addEventListener('change', () => {
        const params = new URLSearchParams(new FormData(form));
        const base = (this.dataset.url || window.location.pathname).split('?')[0];
        window.location.href = base + '?' + params.toString();
      });
    }
  }
  customElements.define('facet-filters', FacetFilters);

  class ProductRecommendations extends HTMLElement {
    connectedCallback() {
      if (this.dataset.loaded || !this.dataset.url) return;
      if ('IntersectionObserver' in window) {
        this.observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            this.observer.disconnect();
            this.load();
          }
        }, { rootMargin: '250px' });
        this.observer.observe(this);
      } else {
        this.load();
      }
    }

    async load() {
      try {
        const res = await fetch(this.dataset.url);
        const fresh = new DOMParser()
          .parseFromString(await res.text(), 'text/html')
          .querySelector('product-recommendations');
        if (fresh && fresh.innerHTML.trim()) {
          this.innerHTML = fresh.innerHTML;
          this.dataset.loaded = 'true';
        }
      } catch (error) {
        this.hidden = true;
      }
    }
  }
  customElements.define('product-recommendations', ProductRecommendations);

  class RecentlyViewedProducts extends HTMLElement {
    connectedCallback() {
      this.limit = parseInt(this.dataset.limit || '4', 10);
      this.grid = this.querySelector('[data-recently-viewed-grid]');
      this.render();
    }

    getItems() {
      try {
        return JSON.parse(localStorage.getItem('purcurex_recently_viewed') || '[]');
      } catch (error) {
        return [];
      }
    }

    render() {
      if (!this.grid) return;
      const current = document.querySelector('[data-current-product]');
      const currentId = current ? JSON.parse(current.textContent).id : null;
      const items = this.getItems().filter((item) => item && item.id !== currentId).slice(0, this.limit);
      if (!items.length) return;
      this.grid.innerHTML = items.map((item) => `
        <a class="recently-viewed__item" href="${escapeHTML(item.url)}">
          ${item.image ? `<img class="recently-viewed__image" src="${escapeHTML(item.image)}" alt="${escapeHTML(item.title)}" loading="lazy">` : ''}
          <span class="recently-viewed__name">${escapeHTML(item.title)}</span>
          <span class="caption">${escapeHTML(item.price || '')}</span>
        </a>
      `).join('');
      this.hidden = false;
    }
  }
  customElements.define('recently-viewed-products', RecentlyViewedProducts);

  function rememberCurrentProduct() {
    const node = document.querySelector('[data-current-product]');
    if (!node) return;
    try {
      const product = JSON.parse(node.textContent);
      const items = JSON.parse(localStorage.getItem('purcurex_recently_viewed') || '[]')
        .filter((item) => item && item.id !== product.id);
      items.unshift(product);
      localStorage.setItem('purcurex_recently_viewed', JSON.stringify(items.slice(0, 12)));
    } catch (error) {
      /* ignore storage errors */
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', rememberCurrentProduct);
  } else {
    rememberCurrentProduct();
  }
})();
