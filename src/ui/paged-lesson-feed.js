(() => {
  class PagedLessonFeed {
    constructor({ grid, root, createCard, onCount, onError, emptyState }) {
      Object.assign(this, { grid, root, createCard, onCount, onError, emptyState });
      this.isPaged = true;
      this.active = false;
      this.items = [];
      this.offset = 0;
      this.total = 0;
      this.revision = 0;
      this.filterKey = '';
      this.batchSize = window.mihrabPerformance?.profile?.batchSize || 24;

      this.pager = document.createElement('nav');
      this.pager.className = 'lesson-pager-bar';
      this.pager.setAttribute('aria-label', 'التنقل بين صفحات الدروس');
      this.pager.hidden = true;

      this.previous = document.createElement('button');
      this.previous.type = 'button';
      this.previous.className = 'lesson-page-control lesson-page-prev';
      this.previous.setAttribute('aria-label', 'الدروس السابقة');
      this.previous.title = 'الدروس السابقة';
      this.previous.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';

      this.pageIndicator = document.createElement('span');
      this.pageIndicator.className = 'lesson-page-indicator';

      this.next = document.createElement('button');
      this.next.type = 'button';
      this.next.className = 'lesson-page-control lesson-page-next';
      this.next.setAttribute('aria-label', 'الدروس التالية');
      this.next.title = 'الدروس التالية';
      this.next.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

      this.pager.append(this.previous, this.pageIndicator, this.next);
      this.root.after(this.pager);

      this.previous.addEventListener('click', () => {
        if (this.offset > 0) this.load(Math.max(0, this.offset - this.batchSize), true);
      });
      this.next.addEventListener('click', () => {
        if (this.offset + this.items.length < this.total) this.load(this.offset + this.batchSize, true);
      });
      grid.replaceChildren();
    }
    release() {
      // Explicitly unload decoded image buffers & release previous batch DOM nodes from memory.
      for (const img of this.grid.querySelectorAll('img')) {
        img.src = '';
        img.removeAttribute('src');
      }
      this.items = [];
      this.grid.replaceChildren();
    }
    setFilter(filter) {
      const key = JSON.stringify(filter);
      if (key === this.filterKey) return;
      this.filterKey = key;
      this.filter = filter;
      this.offset = 0;
      this.revision++;
      this.busy = false;
      if (this.active) this.load(0, true);
    }
    setActive(active) {
      if (this.disposed) return;
      const changed = this.active !== Boolean(active);
      this.active = Boolean(active);
      if (!this.active) {
        this.revision++;
        this.release();
        this.busy = false;
      } else if (changed || !this.items.length) this.load(this.offset);
    }
    async load(offset, scroll = false) {
      if (!this.active || this.disposed || this.busy) return;
      this.busy = true;
      const revision = ++this.revision;
      this.grid.setAttribute('aria-busy', 'true');
      try {
        const page = await window.mihrabApi.getYoutubePage({
          ...this.filter,
          offset: Math.max(0, offset),
        });
        if (revision !== this.revision || !this.active || this.disposed) return;
        const fragment = document.createDocumentFragment();
        for (const video of page.videos) fragment.append(this.createCard(video));
        if (!page.total) fragment.append(this.emptyState());
        const totalPages = Math.max(1, Math.ceil(page.total / this.batchSize));
        const currentPage = Math.min(totalPages, Math.floor(page.offset / this.batchSize) + 1);
        this.pager.hidden = totalPages <= 1;
        if (totalPages > 1) {
          this.previous.disabled = page.offset <= 0;
          this.next.disabled = page.offset + page.videos.length >= page.total;
          this.pageIndicator.textContent = `${currentPage} / ${totalPages}`;
        }
        // Release previous batch memory immediately before mounting the new batch.
        this.release();
        this.offset = page.offset;
        this.total = page.total;
        this.items = page.videos;
        this.grid.append(fragment);
        this.onCount(this.items.length, this.total);
        if (scroll) {
          this.root.scrollTop = 0;
          if (this.root.scrollHeight <= this.root.clientHeight + 2) {
            this.root.scrollIntoView({ block: 'start', behavior: 'instant' });
          }
        }
      } catch (error) {
        if (revision === this.revision) this.onError(error);
      } finally {
        if (revision === this.revision) {
          this.busy = false;
          this.grid.setAttribute('aria-busy', 'false');
        }
      }
    }
    dispose() {
      this.disposed = true;
      this.active = false;
      this.revision++;
      this.pager.remove();
      this.release();
    }
  }
  window.MihrabPagedLessonFeed = PagedLessonFeed;
})();
