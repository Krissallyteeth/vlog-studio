// Serialize changes per record. New edits may arrive while the preceding write is in flight.
export function draftSaver(record, persist, status, delay = 650) {
  let timer, running, dirty = false;
  async function write() {
    try {
      while (dirty) {
        dirty = false;
        status('saving');
        await persist(record);
      }
      status('saved');
      return true;
    } catch (error) {
      dirty = true;
      status('error',error);
      return false;
    } finally {
      running = null;
    }
  }
  function flush() {
    clearTimeout(timer);
    if (!running && dirty) running = write();
    return running || Promise.resolve(true);
  }
  function update(patch, composing = false) {
    Object.assign(record,patch);
    dirty = true;
    clearTimeout(timer);
    status('pending');
    if (!composing) timer = setTimeout(flush,delay);
  }
  return { update, flush, pending:() => dirty || !!running };
}
