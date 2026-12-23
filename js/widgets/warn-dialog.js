/**
 * Nuevo (rama folio-ideas): a warning that asks before going on.
 *
 * Used before importing or exporting Word: says what will be lost and waits
 * for Continue or Cancel. A real <dialog>, so Escape and the backdrop behave
 * as people expect and nothing behind it can be clicked meanwhile.
 *
 *   confirmWarning({ title, intro, items, ok }) → Promise<boolean>
 *     items  a list of short lines (what is lost)
 *     ok     the label of the go-ahead button (default "Continue")
 */
function confirmWarning({ title, intro, items, ok }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'warn-dialog';

    const head = document.createElement('h2');
    head.className = 'warn-dialog-title';
    head.innerHTML = Icons.get('warning');
    head.append(document.createTextNode(title || 'Are you sure?'));
    dlg.appendChild(head);

    if (intro) {
      const p = document.createElement('p');
      p.className = 'warn-dialog-intro';
      p.textContent = intro;
      dlg.appendChild(p);
    }
    if (items && items.length) {
      const ul = document.createElement('ul');
      ul.className = 'warn-dialog-list';
      items.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      dlg.appendChild(ul);
    }

    const bar = document.createElement('div');
    bar.className = 'warn-dialog-bar';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn-secondary';
    cancel.textContent = 'Cancel';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn-primary';
    go.textContent = ok || 'Continue';
    bar.append(cancel, go);
    dlg.appendChild(bar);

    let answer = false;
    const finish = yes => { answer = yes; dlg.close(); };
    cancel.addEventListener('click', () => finish(false));
    go.addEventListener('click', () => finish(true));
    dlg.addEventListener('click', e => { if (e.target === dlg) finish(false); });   // the backdrop
    // Resolved on close, while the click that closed it still counts as the
    // person's own action — the file picker opened right after needs that.
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });

    document.body.appendChild(dlg);
    dlg.showModal();
    cancel.focus();   // the safe answer is the one Enter picks
  });
}
