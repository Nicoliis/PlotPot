/* The "⋯" world-actions dropdown: share, settings, export XML/Markdown, import XML. */

function _worldFileName() {
  const base = (State.currentWorld?.title || 'plotpot')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  return base || 'plotpot';
}

function _wireWorldMenu() {
  // Shares whatever is on screen — the world, a group, or a single card.
  UI.get('btn-share').addEventListener('click', () => Url.copy());

  UI.get('btn-world-settings').addEventListener('click', () => openWorldSettings());

  UI.get('btn-export').addEventListener('click', () => {
    try { downloadFile(exportXML(), _worldFileName() + '.xml', 'application/xml'); }
    catch (e) { console.error('Export XML failed', e); alert('Could not export: ' + e.message); }
  });

  UI.get('btn-export-md').addEventListener('click', () => {
    try { downloadFile(exportMarkdown(), _worldFileName() + '.md', 'text/markdown'); }
    catch (e) { console.error('Export Markdown failed', e); alert('Could not export: ' + e.message); }
  });

  // Nuevo (rama folio-ideas): the same Markdown, as a Word file. Says first
  // what doesn't make it into Word.
  UI.get('btn-export-docx').addEventListener('click', async () => {
    const yes = await confirmWarning({
      title: 'Exporting to Word loses formatting',
      intro: 'Word gets the text and its structure (headings, lists, tables, quotes, bold, italics, links). These are not kept:',
      items: DOCX_EXPORT_LOSES,
      ok: 'Export Word',
    });
    if (!yes) return;
    window.Url?.toast?.('Making the Word file…', 3000);
    try {
      const blob = await markdownToDocxBlob(exportMarkdown(), State.currentWorld?.title);
      downloadFile(blob, _worldFileName() + '.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    } catch (e) {
      console.error('Export Word failed', e);
      alert('Could not export: ' + (e?.message || e));
    }
  });

  UI.get('btn-import').addEventListener('click', () => UI.get('import-file').click());

  UI.get('import-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => { importXML(ev.target.result); buildSidebar(); navigate('home'); };
    reader.readAsText(file);
    e.target.value = '';
  });

  // Nuevo (rama folio-ideas): Markdown → groups/items, through a preview that
  // adds to the world and never replaces it (js/content/import-preview.js).
  UI.get('btn-import-md').addEventListener('click', () => UI.get('import-md-file').click());

  UI.get('import-md-file').addEventListener('change', e => {
    const file = e.target.files[0];
    e.target.value = '';                  // picking the same file again still fires
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => openImportPreview(String(ev.target.result || ''), file.name);
    reader.onerror = () => alert('Could not read ' + file.name);
    reader.readAsText(file);
  });

  // Nuevo (rama folio-ideas): Word → the same preview. Says first what a Word
  // file loses on the way in, and only then asks for the file.
  UI.get('btn-import-docx').addEventListener('click', async () => {
    const yes = await confirmWarning({
      title: 'Importing Word loses formatting',
      intro: 'PlotPot keeps the text and its structure (headings, lists, tables, bold, italics, links). These are not kept:',
      items: DOCX_IMPORT_LOSES,
      ok: 'Choose a Word file…',
    });
    if (yes) UI.get('import-docx-file').click();
  });

  UI.get('import-docx-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    window.Url?.toast?.('Converting ' + file.name + '…', 3000);
    try {
      const md = await docxToMarkdown(await file.arrayBuffer());
      openImportPreview(md, file.name, { fromWord: true });
    } catch (err) {
      console.error('Import Word failed', err);
      alert('Could not read ' + file.name + ' as a Word file: ' + (err?.message || err));
    }
  });
}
