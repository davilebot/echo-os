import { describe, expect, it } from 'vitest';

import { canSeeAccount, visibleAccountIds } from '@/lib/access';
import { listAccounts } from '@/lib/accounts';
import { CARLA, DAVI, LUIZ, RAFAEL, actAs } from '../support/actor';
import { accountIdByName, newClient } from '../support/factory';

describe('isolamento de carteira', () => {
  it('a diretoria vê todas as contas', async () => {
    const me = await actAs(DAVI);
    expect(await visibleAccountIds(me)).toBe('all');
  });

  it('quem cuida de um serviço vê aquela conta, e só ela', async () => {
    const carla = await actAs(CARLA);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    const aurora = await accountIdByName('Aurora Comercial');
    expect(await canSeeAccount(carla, horizonte)).toBe(true);
    expect(await canSeeAccount(carla, aurora)).toBe(false);
  });

  it('o comercial sem conta nem tarefa não vê nenhuma conta', async () => {
    const rafael = await actAs(RAFAEL);
    expect(await visibleAccountIds(rafael)).toEqual([]);
    expect(await listAccounts(rafael)).toEqual([]);
  });

  it('um cliente novo de outro gestor fica fora da carteira do Luiz', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: CARLA, services: [{ shortName: 'Treinamento', cents: 1_500_00 }] });
    const luiz = await actAs(LUIZ);
    expect(await canSeeAccount(luiz, accountId)).toBe(false);
    const carla = await actAs(CARLA);
    expect(await canSeeAccount(carla, accountId)).toBe(true);
  });
});

describe('MRR e saúde', () => {
  it('soma só os itens mensais do contrato ativo', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }, { shortName: 'Treinamento', cents: 2_000_00 }] });
    const davi = await actAs(DAVI);
    const [row] = await listAccounts(davi, [accountId]);
    expect(row.mrrCents).toBe(5_000_00);
  });

  it('contrato que termina em menos de 30 dias sem renovação automática põe a conta em risco', async () => {
    await actAs(DAVI);
    const end = new Date();
    end.setDate(end.getDate() + 20);
    const start = new Date();
    start.setMonth(start.getMonth() - 6);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }], startOn: start.toISOString().slice(0, 10), endOn: end.toISOString().slice(0, 10) });
    const davi = await actAs(DAVI);
    const [row] = await listAccounts(davi, [accountId]);
    expect(row.health).toBe('risco');
    expect(row.causes.some((c) => c.kind === 'contrato')).toBe(true);
  });
});
