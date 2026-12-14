// Общая форма всех страниц. Единственный получатель заявок — CRM.
(() => {
  const modal = document.getElementById('lead-modal');
  const form = document.getElementById('lead-form');
  const product = document.getElementById('lead-product');
  const note = document.getElementById('lead-note');
  const fields = form.elements;
  const submit = form.querySelector('[type=submit]');
  const close = modal.querySelector('[data-close]');
  const crmEndpoint = 'https://crmdop.ru/webhooks/site-leads/sreda';
  let page;

  function showNote(text, error = false) {
    note.textContent = text;
    note.classList.toggle('error', error);
    if (text && modal.open) note.scrollIntoView({block: 'nearest', behavior: 'instant'});
  }

  function openForm(trigger) {
    if (!submit.disabled) {
      showNote('');
      form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
      // CRM определяет услугу по пути страницы, в том числе при отправке из каталога.
      const section = trigger.closest('.product-section') ||
        (trigger.matches('.lead-fab') && document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.product-section'));
      const link = section && section.querySelector('.cv-link-row a[href]');
      const title = link ? section.querySelector('h2') : document.querySelector('.detail-hero h1');
      page = link ? new URL(link.href).pathname : location.pathname;
      product.textContent = title?.textContent.trim() || '';
      product.hidden = !product.textContent;
    }
    modal.showModal();
    modal.querySelector('.lead-box').scrollTop = 0;
  }

  document.querySelectorAll('[data-lead]').forEach(trigger => {
    trigger.addEventListener('click', () => openForm(trigger));
  });
  modal.addEventListener('click', event => {
    if (event.target === modal || event.target === close) modal.close();
  });
  modal.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const last = submit.disabled ? close : submit;
    if (event.target === (event.shiftKey ? close : last)) {
      event.preventDefault();
      (event.shiftKey ? last : close).focus();
    }
  });
  form.addEventListener('input', event => {
    event.target.removeAttribute('aria-invalid');
    event.target.setCustomValidity('');
    showNote('');
  });

  function valid() {
    const phone = fields.phone.value.trim().replace(/[\s()–-]/g, '');
    fields.name.setCustomValidity(fields.name.value.trim() ? '' : 'Укажите ФИО.');
    fields.phone.setCustomValidity(/^\+?\d{10,15}$/.test(phone) ? '' : 'Введите телефон с кодом города или страны.');
    const email = fields.email.value.trim();
    fields.email.setCustomValidity(!email || /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(email) ? '' : 'Проверьте адрес электронной почты.');
    fields.staff.setCustomValidity(fields.staff.validity.badInput ||
      (fields.staff.value && (!Number.isSafeInteger(fields.staff.valueAsNumber) || fields.staff.valueAsNumber < 1))
      ? 'Укажите целое число сотрудников от 1.' : '');
    fields.consent.setCustomValidity(fields.consent.checked ? '' : 'Подтвердите согласие на обработку персональных данных.');
    for (const field of form.querySelectorAll('input')) {
      if (!field.validity.valid) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
    return form.reportValidity();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || fields.hp.value || !valid()) return;
    if (location.origin !== 'https://sredadop.ru') {
      showNote('Для отправки заявки откройте сайт https://sredadop.ru/. Данные не отправлены.', true);
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const options = {signal: controller.signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'};
    const controls = form.querySelectorAll('input, button');
    close.focus({preventScroll: true});
    controls.forEach(el => el.disabled = true);
    showNote('Отправляем…');
    let error = 'Приём заявок временно недоступен. Данные не отправлены.';
    try {
      // Проверка приёма не содержит контактов. Только явное active:true разрешает POST.
      const state = await fetch(crmEndpoint, {...options, cache: 'no-store'});
      const active = state.ok ? (await state.json())?.active : undefined;
      if (active !== true) {
        showNote(active === false ? 'Приём заявок временно приостановлен. Данные не отправлены.' : error, true);
        return;
      }
      const data = {};
      for (const name of ['name', 'phone', 'email', 'company', 'position', 'staff']) {
        data[name] = fields[name].value.trim();
      }
      data.page = page;
      error = 'Не удалось подтвердить получение заявки. Введённые данные остались в форме.';
      const response = await fetch(crmEndpoint, {...options, method: 'POST',
        headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(data), keepalive: true});
      if (response.ok && (await response.json())?.ok === true) {
        form.reset();
        showNote('Спасибо! Заявка отправлена, специалист свяжется с вами.');
      } else {
        showNote(error, true);
      }
    } catch {
      // POST мог дойти до CRM. Не повторяем его автоматически.
      showNote(error, true);
    } finally {
      clearTimeout(timeout);
      controls.forEach(el => el.disabled = false);
    }
  });
})();
