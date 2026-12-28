import { networkOf } from './network-of.function';

describe('networkOf', () => {
    const of = (headers: Record<string, string>, remoteAddress?: string) =>
        networkOf({ headers, socket: { remoteAddress } } as never);

    it.each([
        ['80.1.2.3', '80.1.2.3'],
        ['::ffff:80.1.2.3', '80.1.2.3'],
        ['2A01:0c50:1:2:aaaa:bbbb:cccc:dddd', '2a01:c50:1:2'],
        ['2a01:c50:1:2::1', '2a01:c50:1:2'],
        ['2a01:c50::1', '2a01:c50:0:0'],
        ['::1', '0:0:0:0'],
    ])('should take the network of %s', (address, network) => {
        expect(of({ 'cf-connecting-ip': address })).toBe(network);
    });

    it('should believe the closest one that knows it', () => {
        expect(of({ 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }, '3.3.3.3')).toBe('1.1.1.1');
        expect(of({ 'x-forwarded-for': '2.2.2.2, 10.0.0.1' }, '3.3.3.3')).toBe('2.2.2.2');
        expect(of({}, '3.3.3.3')).toBe('3.3.3.3');
        expect(of({})).toBe('');
    });
});
