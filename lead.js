// Общая форма всех страниц. LEAD_ENDPOINT задан в HTML.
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
      // Передаём привычный путь страницы продукта, без новых полей в таблице.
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

  async function confirmed(response) {
    if (!response.ok) return false;
    const body = (await response.text()).trim();
    if (body === 'OK') return true;
    // HTTP 200 сам по себе не подтверждает приём заявки (например, страница входа Google).
    const result = JSON.parse(body);
    return (result?.ok ?? result?.success) === true;
  }

  async function sendToCrm(body) {
    if (location.origin !== 'https://sredadop.ru') return false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const options = {signal: controller.signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'};
    try {
      // Контакты передаём только при включённом в CRM приёме, без ключей и списка сотрудников на сайте.
      const state = await fetch(crmEndpoint, {...options, cache: 'no-store'});
      if (!state.ok || (await state.json()).active !== true) return false;
      return await confirmed(await fetch(crmEndpoint, {...options, method: 'POST',
        headers: {'Content-Type': 'text/plain;charset=utf-8'}, body, keepalive: true}));
    } finally {
      clearTimeout(timeout);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || fields.hp.value || !valid()) return;
    if (!LEAD_ENDPOINT) {
      showNote('Приём заявок временно недоступен.', true);
      return;
    }
    const data = {};
    for (const name of ['name', 'phone', 'email', 'company', 'position', 'staff']) {
      data[name] = fields[name].value.trim();
    }
    data.page = page;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const controls = form.querySelectorAll('input, button');
    close.focus({preventScroll: true});
    controls.forEach(el => el.disabled = true);
    showNote('Отправляем…');
    try {
      const body = JSON.stringify(data);
      // Оба канала независимы. Если заявку уже приняли, не просим клиента отправлять её повторно.
      const [sheet, crm] = await Promise.allSettled([
        fetch(LEAD_ENDPOINT, {
          method: 'POST',
          headers: {'Content-Type': 'text/plain;charset=utf-8'},
          body,
          signal: controller.signal
        }).then(confirmed),
        sendToCrm(body)
      ]);
      if (sheet.value === true || crm.value === true) {
        form.reset();
        showNote('Спасибо! Заявка отправлена, специалист свяжется с вами.');
      } else {
        showNote('Не удалось подтвердить получение заявки. Введённые данные остались в форме.', true);
      }
    } catch {
      // Запрос мог дойти до обработчика. Не повторяем его автоматически.
      showNote('Не удалось подтвердить получение заявки. Введённые данные остались в форме.', true);
    } finally {
      clearTimeout(timeout);
      controls.forEach(el => el.disabled = false);
    }
  });
})();
