import { createAppLogger, log, toErrorCode } from '../src/log';

describe('app logger (PD-020)', () => {
  it('writes one redacted k=v line per record', () => {
    const lines = [];
    const logger = createAppLogger({
      write: (level, line) => lines.push([level, line]),
      strict: true,
      minLevel: 'info',
    });
    logger.warn('eligibility_refused', {
      reasonCode: 'under_majority_age',
      attemptId: 3,
    });
    expect(lines).toEqual([
      [
        'warn',
        'level=warn event=eligibility_refused seq=1 reasonCode=under_majority_age attemptId=3',
      ],
    ]);
  });

  it('is strict in dev/test: free text throws at call time', () => {
    expect(() => log.info('scan_result', { name: 'Fictitious Name' })).toThrow(
      'PD-020 log schema violation: unknown_field',
    );
  });

  it('field settings: drops info, replaces bad calls with log_rejected', () => {
    const lines = [];
    const logger = createAppLogger({
      write: (level, line) => lines.push(line),
      strict: false,
      minLevel: 'warn',
    });
    logger.info('app_started');
    logger.warn('scan_result', { ticketNumber: '99999-1234567-1' });
    expect(lines).toEqual([
      // seq 1 was the filtered info record: gaps show dropped records.
      'level=warn event=log_rejected seq=2 reasonCode=invalid_value',
    ]);
  });

  it('default sink goes to console with the right method', () => {
    const spies = ['info', 'warn', 'error'].map(m =>
      jest.spyOn(console, m).mockImplementation(() => {}),
    );
    log.info('app_started');
    log.warn('app_locked');
    log.error('app_error', { errorCode: toErrorCode(new Error('boom')) });
    expect(spies.map(s => s.mock.calls.length)).toEqual([1, 1, 1]);
    expect(spies[2].mock.calls[0][0]).toMatch(/errorCode=E_UNKNOWN$/);
    spies.forEach(s => s.mockRestore());
  });
});
