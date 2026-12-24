"""Wrong certificates that verify.py must reject, each made by altering a published one.   python3 test_verify.py

The first eight were accepted by the first version of verify.py; they come from Dot's audit (24 December 2026)."""
import copy, json, os, unittest
import verify
HERE = os.path.dirname(os.path.abspath(__file__))
FIVE = {c['card']: c for c in verify.read(os.path.join(HERE, 'five.json'))}
ROOT2 = ['14142135623730950488/10000000000000000000', '14142135623730950489/10000000000000000000']

def altered(card, /, **changes):
    c = copy.deepcopy(FIVE[card]); c.update(changes); return c

class Rejected(unittest.TestCase):
    def no(self, c, why):
        with self.assertRaisesRegex(ValueError, why): verify.check(c)
    def test_witness_not_a_divisor(self):            # T does not divide P modulo 5
        self.no(altered(1585, w_nonsquare=[5, [0, 1]], degree_L=12), 'does not divide')
    def test_witness_not_a_divisor_no_root(self):
        self.no(altered(1585, w_nonsquare=[5, [0, 1]], degree_L=12, sqrt_w=None), 'does not divide')
    def test_witness_modulus_composite(self):        # 841 = 29^2
        self.no(altered(1585, w_nonsquare=[841, [592, 1]], degree_L=12, sqrt_w=None), 'odd prime')
    def test_inert_modulus_composite(self):
        self.no(altered(1349, inert_prime=25), 'odd prime')
    def test_square_root_over_zero(self):
        self.no(altered(1349, w_nonsquare=None, sqrt_w=[0], degree_L=1), 'denominator')
    def test_field_too_large(self):                  # card 1349 written over Q(sqrt 2)
        c = altered(1349, poly=[-2, 0, 1], interval=ROOT2, w_nonsquare=[17, [11, 1]], degree_K=2, degree_L=4)
        g = lambda q: [4 * q[0], 0] + q[1:]
        c['x'] = {k: g(q) for k, q in c['x'].items()}; c['u'] = {k: g(q) for k, q in c['u'].items()}; c['w'] = g(c['w'])
        self.no(c, 'generator')
    def test_wrong_generator(self):
        self.no(altered(1585, generator='x3'), 'generator')
    def test_wrong_decimal_in_wide_interval(self):
        c = altered(1349, interval=['1/4', '5/8']); c['x']['3'] = [1, 0, 8]; c['coords'][3][0] = '0.4375'
        self.no(c, 'card decimals')
    def test_wrong_degree(self):
        self.no(altered(1349, degree_L=123), 'degrees')
    def test_both_kinds_of_evidence(self):
        self.no(altered(1102, sqrt_w=[1, 1]), 'exactly one')
    def test_reducible_polynomial(self):             # 1349 with P replaced by P * (T - 1)
        self.no(altered(1349, poly=[3, -11, 8], inert_prime=None, degree_K=2), 'reducible')
    def test_equation(self):
        c = altered(1102); c['x']['3'][3] += 1; self.no(c, 'equation')
    def test_pattern(self):
        c = altered(1102); c['classes'][0] = 0
        with self.assertRaises(ValueError): verify.check(c)
    def test_catalog(self):
        cat = verify.read(os.path.join(HERE, '..', '..', 'data', 'catalogs', '6_7.json'))
        verify.bind(list(FIVE.values()), cat)
        with self.assertRaisesRegex(ValueError, 'catalog'): verify.bind([altered(1349, card=1350)], cat)

class Accepted(unittest.TestCase):
    def test_published(self):
        for c in FIVE.values(): self.assertEqual(verify.check(c)[:2], (c['degree_K'], c['degree_L']))

if __name__ == '__main__': unittest.main()
