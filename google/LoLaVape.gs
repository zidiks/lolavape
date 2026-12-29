/** @OnlyCurrentDoc */

// Один раз запустите setup из редактора Apps Script от имени владельца.
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const credentials = PropertiesService.getUserProperties();
  if (!credentials.getProperty('LOLAVAPE_SYNC_KEY')) {
    const ui = SpreadsheetApp.getUi();
    const response = ui.prompt('LoLaVape', 'Вставьте ключ синхронизации с сайтом', ui.ButtonSet.OK_CANCEL);
    if (response.getSelectedButton() !== ui.Button.OK) return;
    const key = response.getResponseText().trim();
    if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Проверьте ключ синхронизации');
    credentials.setProperty('LOLAVAPE_SYNC_KEY', key);
  }
  sync_('full', true);
  onOpen();
  book.toast('Автообновление включено', 'LoLaVape');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('LoLaVape')
    .addItem('Синхронизировать сейчас', 'syncNow').addToUi();
}

function syncNow() {
  sync_('full');
}

function priceEdit(event) {
  const range = event.range;
  const sheet = range.getSheet().getName();
  if (range.getLastRow() < 2) return;
  if ((sheet === 'Правила' && range.getRow() <= 7 && range.getColumn() <= 8) ||
      (sheet === 'Товары' && range.getColumn() <= 5 && range.getLastColumn() >= 5)) {
    sync_('edit');
  }
}

function priceTimer() {
  sync_('timer');
}

function install_(book) {
  // Повторная установка меняет только наши два триггера.
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (['priceEdit', 'priceTimer'].includes(trigger.getHandlerFunction())) {
      ScriptApp.deleteTrigger(trigger);
    }
  }
  ScriptApp.newTrigger('priceEdit').forSpreadsheet(book).onEdit().create();
  ScriptApp.newTrigger('priceTimer').timeBased().everyMinutes(5).create();
}

function request_(headers, path, body) {
  const options = {headers, followRedirects: false, muteHttpExceptions: true};
  if (body) Object.assign(options, {method: 'post', contentType: 'application/json', payload: body});
  const response = UrlFetchApp.fetch('https://lolavape.vercel.app/api/pricing' + path, options);
  const code = response.getResponseCode();
  if (code === 204 && !body) return null;
  let data;
  try { data = JSON.parse(response.getContentText()); } catch (_) { /* Ошибка хостинга */ }
  if (code === 401) PropertiesService.getUserProperties().deleteProperty('LOLAVAPE_SYNC_KEY');
  if (code !== 200 || !data) throw new Error(data?.error || 'Нет ответа от сайта (HTTP ' + code + ')');
  return data;
}

function sync_(mode, install) {
  const lock = LockService.getDocumentLock();
  lock.waitLock(25000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const rules = book.getSheetByName('Правила');
    const items = book.getSheetByName('Товары');
    const props = PropertiesService.getDocumentProperties();
    const status = text => rules.getRange('A12').setValue(
      Utilities.formatDate(new Date(), 'Europe/Minsk', 'dd.MM.yyyy HH:mm:ss') + '  ·  ' + text
    );
    try {
      const secrets = PropertiesService.getUserProperties();
      const keyName = 'LOLAVAPE_SYNC_KEY';
      const key = secrets.getProperty(keyName);
      if (!key) throw new Error('Запустите setup от имени владельца таблицы');
      const headers = {Authorization: 'Bearer ' + key, 'X-Spreadsheet-Id': book.getId()};
      let sourceUpdatedAt = props.getProperty('sourceUpdatedAt');
      if (mode !== 'edit' || !sourceUpdatedAt) {
        const path = mode === 'timer' && sourceUpdatedAt ? '?since=' + encodeURIComponent(sourceUpdatedAt) : '';
        const fetchHeaders = mode === 'edit' ? headers : {...headers, 'X-Refresh-Source': '1'};
        const source = request_(fetchHeaders, path);
        if (install) install_(book);
        if (source) {
          mergeProducts_(items, source.products);
          SpreadsheetApp.flush();
          sourceUpdatedAt = source.sourceUpdatedAt;
          props.setProperty('sourceUpdatedAt', sourceUpdatedAt);
        }
      }

      const inputs = rules.getRange('A2:H7');
      const count = items.getLastRow() - 1;
      if (inputs.getFormulas().flat().some(Boolean) ||
          items.getRange(2, 5, count).getFormulas().flat().some(Boolean)) {
        throw new Error('Уберите формулы из правил и ручных цен');
      }
      const rows = items.getRange(2, 5, count, 4).getValues().map(([manual, final, , id]) => [id, manual, final]);
      const body = JSON.stringify({sourceUpdatedAt, rules: inputs.getValues(), rows});
      // Подхватываем пропущенные правки и повторяем публикацию после сбоя.
      const digest = Utilities.base64Encode(Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256, body, Utilities.Charset.UTF_8
      ));
      if (mode !== 'full' && props.getProperty('published') === digest) return;
      const result = request_(headers, '', body);
      props.setProperty('published', digest);
      status('Цены на сайте обновлены. Товаров в каталоге — ' + result.products);
    } catch (error) {
      props.deleteProperty('published');
      status('Ошибка синхронизации. ' + error.message);
      throw error;
    }
  } finally {
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

function mergeProducts_(sheet, products) {
  if (!products.length) throw new Error('Источник вернул пустой каталог');
  const incoming = new Map(products.map(row => [row[0], row]));
  const existing = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  const seen = new Set();
  const all = existing.map(([group, name, , , , , , id]) => {
    if (!id || seen.has(id)) throw new Error('Проверьте идентификаторы на листе «Товары»');
    seen.add(id);
    const row = incoming.get(id);
    incoming.delete(id);
    return row || [id, group, name, null, 'В архиве'];
  });
  all.push(...incoming.values());
  if (incoming.size) {
    const start = existing.length + 2;
    const extra = all.length + 1 - sheet.getMaxRows();
    if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
    sheet.getRange('A2:H2').copyFormatToRange(sheet, 1, 8, start, all.length + 1);
    sheet.setRowHeights(start, incoming.size, sheet.getRowHeight(2));
    const rule = sheet.getRange('E2').getDataValidation();
    if (!rule) throw new Error('Восстановите проверку ручной цены в E2');
    const condition = rule.getCriteriaValues()[0].replace(/\bE2\b/g, 'E' + start);
    sheet.getRange(start, 5, incoming.size).setDataValidation(rule.copy().requireFormulaSatisfied(condition).build());
    for (const col of [4, 6]) {
      const formula = sheet.getRange(2, col).getFormulaR1C1();
      if (!formula) throw new Error('Проверьте формулы D2 и F2 на листе «Товары»');
      sheet.getRange(start, col, incoming.size).setFormulaR1C1(formula);
    }
  }
  // E никогда не перезаписывается. Любой текст поставщика записываем как текст.
  const literal = value => /^[=+'@-]/.test(value) ? "'" + value : value;
  sheet.getRange(2, 7, all.length, 2).setValues(all.map(([id, , , , stock]) => [literal(stock), literal(id)]));
  sheet.getRange(2, 1, all.length, 3).setValues(all.map(([, group, name, price]) => [literal(group), literal(name), price ?? '']));
}
