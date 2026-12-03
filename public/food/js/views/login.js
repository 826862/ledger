import { api } from '../api.js';
import { showError, busy } from '../ui.js';

export default {
  async render(el, params, query) {
    el.innerHTML = `
      <section class="login">
        <div class="login-mark" aria-hidden="true"><img src="/food/icon.svg" width="64" height="64" alt=""></div>
        <h1>飲食日記</h1>
        <p class="muted">和記帳本用同一組密碼</p>
        <form id="login-form" class="stack">
          <label class="field"><span>密碼</span>
            <input type="password" name="password" autocomplete="current-password" required autofocus></label>
          <button class="btn primary block" type="submit">登入</button>
        </form>
      </section>`;
    const form = el.querySelector('#login-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await busy(form.querySelector('button'), async () => {
        try {
          await api.login(form.password.value);
          location.hash = query.next && query.next.startsWith('#/') && !query.next.startsWith('#/login') ? query.next : '#/';
        } catch (err) { showError(err); }
      });
    });
  },
};
