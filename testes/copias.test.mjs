// Cópia de segurança diária do banco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.TZ_OPERACAO = 'America/Fortaleza';

const { db } = await import('../server/db.mjs');
const { fazerCopia } = await import('../server/copias.mjs');

test('faz uma cópia por dia, legível, e guarda só as mais recentes', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-copias-'));
  try {
    db.exec("CREATE TABLE IF NOT EXISTS teste_copia (x TEXT); INSERT INTO teste_copia VALUES ('ok')");

    const primeira = fazerCopia({ pasta, manter: 3, agora: new Date('2026-12-01T15:00:00Z') });
    assert.ok(primeira.endsWith('nico-task-2026-12-01.sqlite'));
    assert.equal(fazerCopia({ pasta, manter: 3, agora: new Date('2026-12-01T20:00:00Z') }), null, 'não repete no mesmo dia');

    const copia = new DatabaseSync(primeira, { readOnly: true });
    assert.equal(copia.prepare('SELECT x FROM teste_copia').get().x, 'ok');
    copia.close();

    for (const dia of ['02', '03', '04', '05']) fazerCopia({ pasta, manter: 3, agora: new Date(`2026-12-${dia}T15:00:00Z`) });
    const ficaram = fs.readdirSync(pasta).filter((f) => f.endsWith('.sqlite')).sort();
    assert.deepEqual(ficaram, ['nico-task-2026-12-03.sqlite', 'nico-task-2026-12-04.sqlite', 'nico-task-2026-12-05.sqlite']);
    assert.ok(!fs.readdirSync(pasta).some((f) => f.endsWith('.parcial')));
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});
