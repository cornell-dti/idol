import ReimbursementRequestDao from '../src/dao/ReimbursementRequestDao';
import PermissionsManager from '../src/utils/permissionsManager';
import { fakeIdolLead, fakeIdolMember, fakeReimbursementRequest } from './data/createData';
import { updateReimbursementRequest } from '../src/API/reimbursementAPI';

describe('updateReimbursementRequest status gate', () => {
  const updateRequestMock = jest.fn((req) => Promise.resolve(req));

  beforeAll(() => {
    ReimbursementRequestDao.prototype.updateRequest = updateRequestMock;
  });

  beforeEach(() => {
    updateRequestMock.mockClear();
  });

  afterAll(() => {
    jest.clearAllMocks();
  });

  test('requester can edit a pending request', async () => {
    const requester = fakeIdolMember();
    const existing = {
      ...fakeReimbursementRequest(),
      status: 'pending',
      requesterId: requester.email,
      isImmutable: false
    };
    ReimbursementRequestDao.prototype.getRequest = jest.fn().mockResolvedValue(existing);
    PermissionsManager.isLeadOrAdmin = jest.fn().mockResolvedValue(false);

    await expect(updateReimbursementRequest(existing, requester)).resolves.toBeDefined();
    expect(updateRequestMock).toHaveBeenCalled();
  });

  test('requester can edit a needs_changes request', async () => {
    const requester = fakeIdolMember();
    const existing = {
      ...fakeReimbursementRequest(),
      status: 'needs_changes',
      requesterId: requester.email,
      isImmutable: false
    };
    ReimbursementRequestDao.prototype.getRequest = jest.fn().mockResolvedValue(existing);
    PermissionsManager.isLeadOrAdmin = jest.fn().mockResolvedValue(false);

    await expect(updateReimbursementRequest(existing, requester)).resolves.toBeDefined();
    expect(updateRequestMock).toHaveBeenCalled();
  });

  test('requester cannot edit an approved request', async () => {
    const requester = fakeIdolMember();
    const existing = {
      ...fakeReimbursementRequest(),
      status: 'approved',
      requesterId: requester.email,
      isImmutable: false
    };
    ReimbursementRequestDao.prototype.getRequest = jest.fn().mockResolvedValue(existing);
    PermissionsManager.isLeadOrAdmin = jest.fn().mockResolvedValue(false);

    await expect(updateReimbursementRequest(existing, requester)).rejects.toMatchObject({
      errorCode: 400,
      reason: expect.stringMatching(/pending or awaiting changes/)
    });
    expect(updateRequestMock).not.toHaveBeenCalled();
  });

  test('lead can edit an approved request', async () => {
    const lead = fakeIdolLead();
    const existing = {
      ...fakeReimbursementRequest(),
      status: 'approved',
      isImmutable: false
    };
    ReimbursementRequestDao.prototype.getRequest = jest.fn().mockResolvedValue(existing);
    PermissionsManager.isLeadOrAdmin = jest.fn().mockResolvedValue(true);

    await expect(updateReimbursementRequest(existing, lead)).resolves.toBeDefined();
    expect(updateRequestMock).toHaveBeenCalled();
  });
});
