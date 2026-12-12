\\ am.gp: Mordell-Weil bases with proof and integral points on elliptic curves over Q, for PARI/GP.
\\ Part of the Diophantine Analyzer (affinemess.com). GPL v2 or later, like PARI and like Sage, whose
\\ integral_points() (Mardaus, Nagel, Cremona 2008; Cohen, Number Theory I, section 8.7) am_intpts follows.
\\ Differences from Sage: real precision follows the size of the numbers (Sage works with 53 bits throughout),
\\ and a failed LLL step is retried with a larger scale instead of being papered over.

am_version = "4";
am_say(s) = if (am_verbose, print(s));
am_verbose = 0;

\\ every torsion point, [0] first
am_torsion(E) =
{ my(T = elltors(E), L = [[0]], g, o, M);
  for (i = 1, #T[2], g = T[3][i]; o = T[2][i]; M = List();
    for (j = 0, o - 1, my(Q = ellmul(E, g, j)); for (k = 1, #L, listput(M, elladd(E, L[k], Q))));
    L = Vec(M));
  L;
}

\\ Silverman's bound B with |h(x(P)) - hhat(P)| <= B for all P (h = log max(|num x|, |den x|), hhat = ellheight);
\\ the same formula as Sage's silverman_height_bound (Silverman 1990 with Bremner's constant 0.961).
am_silverman(E) =
{ my(D = E.disc, j = E.j, b2 = E.b2, h = x -> log(max(abs(numerator(x)), abs(denominator(x)))), hoo = x -> log(max(abs(x), 1)), mu);
  mu = h(D)/12 + hoo(j)/12 + hoo(b2/12)/2 + if (b2, log(2)/2, 0);
  max(2*(h(j)/24 + mu + 0.961), 2*(mu + 1.07));
}

am_hermite = [1, 4/3, 2, 4, 8, 64/3, 64, 256]; \\ gamma_r^r for r = 1..8

\\ independent subset test: the height-pairing determinant is not (numerically) zero
am_reg(E, V) = if (#V, matdet(ellheightmatrix(E, V)), 1.);

\\ Mordell-Weil group of E (integral model). Returns [status, lo, hi, basis, notes, lf]; lf = 1 when the rank
\\ came from the L-function and not from the 2-descent alone:
\\   status 2: rank = #basis proven and basis proven to generate E(Q) modulo torsion
\\   status 1: rank = #basis proven (lo = hi = #basis), basis generates a subgroup of finite index only
\\   status 0: rank not proven; lo <= rank <= hi, basis = independent points found
\\ Proofs: the upper bound is ellrank's 2-descent with the Cassels pairing; the lower bound is the number of
\\ independent points exhibited (never a parity argument). Saturation: every non-torsion point has
\\ hhat >= lam (all points of smaller height would have h(x) <= lam + Silverman's bound, and ellratpoints lists
\\ those), so the index is at most sqrt(Reg * gamma_r^r / lam^r) (Siksek 1995); ellsaturation removes every
\\ prime up to that.
am_heegner = 0; \\ set to 1 to look for a Heegner point when the rank is 1 and no point was found (can take minutes)
am_mw(E, effort = 1, hmax = 2000000) =
{ my(v, lo, hi, V, notes = List(), B, lam, pts, r, R, ind, tors, m, ok = 0, ar = -1, Lv);
  v = ellrank(E); hi = v[2]; V = v[4];
  for (e = 1, effort, if (#V >= hi, break); v = ellrank(E, e, V); hi = min(hi, v[2]); V = v[4]);
  if (#V < hi,
    \\ the L-function: L(E,1) != 0 gives rank 0 (Kolyvagin), a simple zero gives rank 1 (Gross-Zagier, Kolyvagin)
    iferr(Lv = ellanalyticrank(E); ar = Lv[1], err, ar = -1);
    if (ar == 0, listput(notes, Str("2-descent alone gives rank <= ", hi, "; L(E,1) = ", precision(Lv[2], 19), " is not 0, so the rank is 0 (Kolyvagin)")); hi = 0; V = []);
    if (ar == 1 && hi >= 1, listput(notes, Str("2-descent alone gives rank <= ", hi, "; L(E,s) has a simple zero at s = 1 (L'(E,1) = ", precision(Lv[2], 19), "), so the rank is 1 (Gross-Zagier, Kolyvagin)")); hi = 1; if (#V > 1, V = [V[1]])));
  if (#V < hi && hi == 1 && am_heegner && ellrootno(E) == -1,
    iferr(my(P = ellheegner(E)); if (ellorder(E, P) == 0, V = [P]; listput(notes, "generator from a Heegner point")), err, listput(notes, "no Heegner point computed")));
  lo = #V; r = #V;
  if (hi == 0, return([2, 0, 0, [], Vec(notes), ar >= 0 && ar <= 1]));
  if (lo < hi,
    if (ar == 1, listput(notes, "no point of infinite order was found: its height is large"); return([0, 1, 1, V, Vec(notes), ar >= 0 && ar <= 1]));
    listput(notes, Str("PARI's own lower bound, which assumes that the 2-part of the Tate-Shafarevich group is finite, is ", v[1]));
    return([0, lo, hi, V, Vec(notes), ar >= 0 && ar <= 1]));
  \\ rank proven = r. Saturate.
  if (r > #am_hermite, return([1, r, r, V, Vec(notes), ar >= 0 && ar <= 1]));
  V = ellsaturation(E, V, 30);
  B = am_silverman(E);
  lam = log(hmax) - B;
  if (lam <= 0.05, listput(notes, Str("height bound ", B, " too large to bound the index")); return([1, r, r, V, Vec(notes), ar >= 0 && ar <= 1]));
  lam = min(lam, 4);
  pts = ellratpoints(E, floor(exp(lam + B)) + 1);
  m = lam;
  for (i = 1, #pts, my(hh = ellheight(E, pts[i])); if (hh < m && ellorder(E, pts[i]) == 0, m = hh));
  R = am_reg(E, V);
  ind = sqrtint(floor(R * am_hermite[r] / (m*(1 - 1e-9))^r * (1 + 1e-9)) + 1);
  listput(notes, Str("every non-torsion point has canonical height >= ", m, "; index <= ", ind));
  if (ind > 3000, return([1, r, r, V, Vec(notes), ar >= 0 && ar <= 1]));
  if (ind >= 30, V = ellsaturation(E, V, ind + 1));
  [2, r, r, V, Vec(notes)];
}

\\ rational Gram-Schmidt squared norms of the columns of the integer matrix L
am_gs2(L) =
{ my(n = #L, Bs = vector(n), N = vector(n));
  for (i = 1, n, my(b = L[,i]);
    for (j = 1, i - 1, b -= ((L[,i]~ * Bs[j]) / N[j]) * Bs[j]);
    Bs[i] = b; N[i] = b~ * b);
  N;
}

\\ integer x in [a, b] that are x-coordinates of points
am_xrange(E, a, b) = { my(L = List()); for (x = a, b, if (#ellordinate(E, x), listput(L, x))); Vec(L); }

\\ All integral points of E (integral model) given a basis of E(Q) modulo torsion.
\\ Returns the sorted vector of their x-coordinates.
am_intpts(E, base) =
{ my(r = #base, tors = am_torsion(E), xs = List(), D = E.disc, j = E.j, b2 = E.b2, b2_12 = E.b2/12, pol, e1, e2, e3, rts, emax,
     M, U, eig, c2, maxeig, hE, w1, w2, mu, c1, c3, c5, c7, lg, hm, c9h, c9, n, c10, top, bottom, bound, Hq, f, lc9, lc5, x0, x1, Bs, xb, res);
  for (i = 1, #tors, if (#tors[i] == 2 && denominator(tors[i][1]) == 1, listput(xs, tors[i][1])));
  if (r == 0, return(Set(Vec(xs))));
  pol = 4*'x^3 - (E.c4/12)*'x - E.c6/216;
  localprec(77);
  if (D > 0,
    rts = polrootsreal(pol); e1 = rts[1]; e2 = rts[2]; e3 = rts[3]; emax = max(abs(e1), abs(e3));
    \\ make the basis a basis of the points on the identity component (x + b2/12 >= e3)
    my(mid = (e2 + e3)/2, onid = P -> (P[1] + b2_12 > mid), tegg = select(T -> #T == 2 && !onid(T), tors), fid = apply(onid, base), nb = base, i0 = 0);
    if (#tegg, for (i = 1, r, if (!fid[i], nb[i] = elladd(E, base[i], tegg[1]))),
      for (i = 1, r, if (!fid[i], if (!i0, i0 = i; nb[i] = ellmul(E, base[i], 2), nb[i] = elladd(E, base[i], base[i0])))));
    base = nb
  ,
    rts = polroots(pol); e3 = polrootsreal(pol)[1]; emax = vecmax(abs(rts)));
  M = ellheightmatrix(E, base);
  U = qflllgram(M); base = vector(r, jj, my(P = [0]); for (i = 1, r, P = elladd(E, P, ellmul(E, base[i], U[i, jj]))); P);
  M = ellheightmatrix(E, base);
  eig = qfjacobi(M)[1]; c2 = vecmin(eig) * (1 - 1e-12); maxeig = vecmax(eig) * (1 + 1e-12);
  if (c2 <= 0, error("am_intpts: the points are not independent"));
  \\ height of the curve, as in Sage's E.height()
  my(c4 = E.c4, c6 = E.c6, hj = if (j == 0, 1., log(max(abs(numerator(j)), abs(denominator(j))))), hgs);
  hgs = if (c4 && c6, max(1, max(log(abs(c4/12)), log(abs(c6/216)))), !c4 && !c6, 1, !c4, max(1, log(abs(c6/216))), max(1, log(abs(c4/12))));
  hE = max(1, max(hj, hgs));
  w1 = E.omega[1]; w2 = E.omega[2];
  mu = log(abs(D))/6;
  if (j != 0, mu += max(1, log(abs(j)))/6);
  if (b2 != 0, mu += max(1, log(abs(b2))) + log(2), mu += 1);
  c1 = exp(mu + 2.14);
  c3 = w1^2*abs(b2)/48 + 8;
  c5 = sqrt(c1*c3);
  c7 = abs(3*Pi/(w1^2*imag(w1/w2)));
  n = r + 1;
  \\ first bound on the coefficients from David's lower bound for linear forms in elliptic logarithms
  lg = vector(r, i, abs(ellpointtoz(E, base[i])));
  hm = vector(r, i, max(max(ellheight(E, base[i]), hE), c7*lg[i]^2));
  c9h = vector(r, i, sqrt(hm[i])/lg[i]);
  c9 = exp(1)/sqrt(c7) * vecmin(c9h);
  c10 = 2 * 10^(8 + 7*n) * (2/exp(1))^(2*n^2) * (n + 1)^(4*n^2 + 10*n) * log(c9)^(-2*n - 1) * vecprod(hm);
  lc9 = log(c9); lc5 = log(c5);
  f = (bd -> my(lr = log(r) + bd*log(10)); c10*(lr + lc9)*(log(lr) + hE + lc9)^(n + 1) > c2/2*100.^bd - lc5);
  top = 128; bottom = 0;
  while (f(top), bottom = top; top *= 2);
  while (top >= bottom, bound = (bottom + top)\2; if (f(bound), bottom = bound + 1, top = bound - 1));
  bound = bottom; \\ the least exponent for which the inequality fails: |n_i| <= 10^bound
  Hq = 10^bound;
  am_say(Str("  David's lower bound for linear forms in elliptic logarithms gives |n_i| <= 10^", bound, "."));
  \\ LLL reduction of the bound
  my(done = 0, tries = 0, scale = 10);
  while (!done,
    my(c = Hq^n * scale, dig = #digits(c) + 40, L, R, G, b1, c1L, dL0, Q, T, low, Hn, zz, ww);
    localprec(dig);
    my(E2 = ellinit(E[1..5]));
    zz = vector(r, i, my(z = ellpointtoz(E2, base[i])); if (abs(imag(z)) > 1e-20, error("am_intpts: a basis point is off the identity component")); real(z));
    ww = E2.omega[1];
    L = matid(n);
    for (i = 1, r, L[n, i] = round(c*zz[i]));
    L[n, n] = max(1, round(c*ww));
    R = L * qflll(L);
    G = am_gs2(R);
    b1 = R[,1]~ * R[,1];
    c1L = vecmax(vector(n, i, b1/G[i]));
    dL0 = b1 / c1L;
    Q = r*Hq^2; T = (1 + 3/2*r*Hq)/2;
    if (dL0 <= T^2 + Q,
      tries++; if (tries > 6, done = 1, scale *= 10^10)
    ,
      low = (sqrt(dL0 - Q) - T)/c;
      if (low >= c5, Hn = 1, Hn = ceil(sqrt(log(low/c5)/(-c2/2))); if (Hn < 1, Hn = 1));
      am_say(Str("  LLL reduction lowers the bound from ", if (Hq > 10^6, Str("10^", #digits(Hq) - 1), Hq), " to ", min(Hn, Hq), "."));
      if (Hn >= Hq || Hn == 1 || Hn > 0.9*Hq, done = 1);
      if (Hn < Hq, Hq = Hn);
      tries = 0; scale = 10));
  if (Hq > 10^5, error("am_intpts: the coefficient bound could not be reduced"));
  am_say(Str("  So |n_i| <= ", Hq, " for every integral point outside a small range of x, which is searched directly; all ", (2*Hq + 1)^r * #tors, " combinations are then checked."));
  \\ small points: the egg, and the identity component up to x + b2/12 = 2 max|e_i|
  if (D > 0, my(L = am_xrange(E, ceil(e1 - b2_12), floor(e2 - b2_12))); for (i = 1, #L, listput(xs, L[i])));
  x0 = ceil(e3 - b2_12); x1 = ceil(2*emax - b2_12);
  my(L = am_xrange(E, x0, x1)); for (i = 1, #L, listput(xs, L[i]));
  \\ points sum n_i P_i + T with |n_i| <= Hq
  Bs = am_silverman(E);
  res = am_bounded(E, base, tors, Hq, Bs, M);
  for (i = 1, #res, listput(xs, res[i]));
  \\ close under translation by torsion
  my(S = Set(Vec(xs)), S2 = List());
  if (#tors > 1, for (i = 1, #S, my(y = ellordinate(E, S[i])); for (k = 1, #y, for (t = 1, #tors, my(Qp = elladd(E, [S[i], y[k]], tors[t])); if (#Qp == 2 && denominator(Qp[1]) == 1, listput(S2, Qp[1]))))));
  Set(concat(S, Vec(S2)));
}

\\ x-coordinates of the integral points sum n_i P_i + T with |n_i| <= N. A point with coefficients n has
\\ hhat = n~ M n, so |x| <= exp(Bs + n~ M n): the logarithms are first taken to 57 digits, enough to settle
\\ every point with |x| < 10^15, and a candidate with larger |x| is recomputed exactly.
am_bounded(E, base, tors, N, Bs, M) =
{ my(r = #base, xs = List(), zt, z, w1, w2);
  if (r == 1 && N <= 12,
    my(P = [0]); for (k = 0, N, for (t = 1, #tors, my(Q = elladd(E, P, tors[t])); if (#Q == 2 && denominator(Q[1]) == 1, listput(xs, Q[1]))); P = elladd(E, P, base[1]));
    return(Set(Vec(xs))));
  localprec(57);
  my(E2 = ellinit(E[1..5]));
  z = vector(r, i, ellpointtoz(E2, base[i])); zt = vector(#tors, t, if (#tors[t] == 2, ellpointtoz(E2, tors[t]), 0));
  w1 = E2.omega[1]; w2 = E2.omega[2];
  \\ Loop over n = (m, k): m runs over the first r-1 coordinates, k over the last. For each m the real point
  \\ R = sum m_i P_i - N P_r + T is computed once from its logarithm, then P_r is added 2N times in real
  \\ arithmetic. The logarithm u of every point is tracked too: when u is within 1e-7 of the lattice (|x| is
  \\ 10^14 or more) that point is computed exactly, and the walk restarts from the logarithm afterwards.
  my(Pr = [1.*base[r][1], 1.*base[r][2]], red, pt);
  red = (u -> my(b = round(imag(u)/imag(w2)), a); u -= b*w2; a = round(real(u)/w1); u - a*w1);
  pt = (u -> my(Q = ellztopoint(E2, u)); [real(Q[1]), real(Q[2])]);
  forvec (mm = vector(r - 1, i, [-N, N]),
    my(zz = sum(i = 1, r - 1, mm[i]*z[i]) - N*z[r]);
    for (t = 1, #tors,
      my(u0 = zz + zt[t], R = 0, fresh = 1);
      for (k = -N, N,
        my(u = red(u0 + (k + N)*z[r]), d = abs(u));
        if (d < 1e-7,
          if (d > 1e-30, my(P = tors[t]); for (i = 1, r - 1, P = elladd(E, P, ellmul(E, base[i], mm[i]))); P = elladd(E, P, ellmul(E, base[r], k)); if (#P == 2 && denominator(P[1]) == 1, listput(xs, P[1])));
          fresh = 1; next);
        \\ adding P_r to a real point that is P_r or -P_r itself would divide by a rounding error: start afresh there
        if (fresh || abs(R[1] - Pr[1]) < 1e-15, R = pt(u); fresh = 0, R = elladd(E2, R, Pr));
        my(xi = round(R[1]));
        if (abs(R[1] - xi) < 1e-12 && #ellordinate(E, xi), listput(xs, xi)))));
  Set(Vec(xs));
}

\\ What is known about E(Q), printed in words; returns [proven, pts] where pts lists the integral points
\\ [x, y] of E (both signs of y) and proven = 1 when the list is proven complete.
am_integral(E) =
{ my(m = am_mw(E), st = m[1], V = m[4], T = elltors(E), xs, pts = List(), old = am_verbose);
  print("Torsion: ", if (T[1] == 1, "E has no rational torsion point other than O.", Str("the torsion subgroup has order ", T[1], " (structure ", T[2], ").")));
  if (m[3] == 0,
    print("Rank: 0", if (#m[5], "", ", proven by PARI's ellrank (2-descent with the Cassels pairing)"), ", so E(Q) is finite: only torsion points."),
    st >= 1,
    print("Rank: ", #V, ". The upper bound rank <= ", m[3], " is proven", if (#m[5] > 1, "", " by ellrank's 2-descent"), ", and these ", #V, " independent point(s) of infinite order show rank >= ", #V, "."),
    m[2] == m[3],
    print("Rank: ", m[3], ", but no point of infinite order was found, so there is no basis."),
    print("Rank: NOT proven. rank <= ", m[3], ", but only ", #V, " independent point(s) of infinite order were found."));
  if (#V, print("Points found: ", V));
  for (i = 1, #m[5], print("  (", m[5][i], ")"));
  if (st == 2 && #V, print("Basis: the index bound above and ellsaturation show that these points generate E(Q) modulo torsion."));
  if (st == 1, print("Basis: NOT proven. The points generate a subgroup of finite index, which could not be shown to be everything."));
  if (st == 2,
    if (#V, print("Integral points, by elliptic logarithms (the method of Stroeker-Tzanakis and Gebel-Petho-Zimmer, as in Cohen's Number Theory I, 8.7):"));
    am_verbose = 1; xs = am_intpts(E, V); am_verbose = old
  ,
    print("So the integral points below are those found by a search (|x| <= 10^7) and from the points above: NOT proven complete.");
    xs = if (#V, iferr(am_intpts(E, V), err, []), []);
    my(L = ellratpoints(E, [10^7, 1])); xs = Set(concat(xs, vector(#L, i, L[i][1]))));
  for (i = 1, #xs, my(y = ellordinate(E, xs[i])); for (k = 1, #y, listput(pts, [xs[i], y[k]])));
  [st == 2, Vec(pts)];
}

\\ Rank report for a curve where only the rank matters. Prints, and returns [status, lo, hi, points] as am_mw.
am_rank(E) =
{ my(m = am_mw(E), V = m[4], T = elltors(E));
  print("Torsion: order ", T[1], if (T[1] > 1, Str(" (structure ", T[2], ", generators ", T[3], ")"), ""), ".");
  if (m[3] == 0, print("Rank: 0", if (#m[5], "", ", proven by PARI's ellrank (2-descent with the Cassels pairing)"), "."),
    m[1] >= 1, print("Rank: ", #V, ". The upper bound rank <= ", m[3], " is proven", if (#m[5] > 1, "", " by ellrank's 2-descent"), ", and ", #V, " independent point(s) of infinite order show rank >= ", #V, "."),
    m[2] == m[3], print("Rank: ", m[3], ", but no point of infinite order was found."),
    print("Rank: NOT proven: rank <= ", m[3], "; ", #V, " independent point(s) of infinite order were found, so ", #V, " <= rank <= ", m[3], "."));
  if (#V, print("Points of infinite order", if (m[1] == 2, " (a basis modulo torsion, proven)", ""), ": ", V));
  for (i = 1, #m[5], print("  (", m[5][i], ")"));
  m;
}

\\ ---------------------------------------------------------------------------------------------------------
\\ Descent in a quadratic field: every integer solution of x^2 + D = M*y^p (p an odd prime, D and M nonzero).
\\ Write -D = s^2*d0 with d0 squarefree, K = Q(sqrt(d0)), th = s*sqrt(d0), al = x + th, so al*conj(al) = M*y^p.
\\ 1. A prime ideal dividing al and conj(al) divides 2*th. So the ideal (al) is A*B^p, where A is supported on
\\    the primes above 2*D*M with exponents e(P) in [0, p-1], e(P) + e(conj P) = v_P(M) (mod p), and for a prime
\\    P not dividing 2*D one of e(P), e(conj P) is 0; at a split prime above 2*D the smaller of the two true
\\    exponents is at most v_P(2*th).
\\ 2. Choose an ideal C with C*B principal, B*C = (be), be in C. Then A*C^(-p) = (ga) is principal and
\\    al = u * ga * be^p with a unit u, which matters only modulo p-th powers of units.
\\ 3. be = a*w1 + b*w2 on a Z-basis of C. The coefficient of sqrt(d0) in u*ga*be^p is a binary form of degree p
\\    in (a, b), and it equals s: a Thue equation. x is the other coefficient.
\\ When d0 = 1 the field is replaced by Q x Q: x - s = a1*U^p, x + s = a2*V^p and a2*V^p - a1*U^p = 2s.
\\ Returns a vector that am_js prints; every solution listed is checked by substitution.
\\ ---------------------------------------------------------------------------------------------------------

am_js(x) =
{ my(t = type(x), L);
  if (t == "t_VEC" || t == "t_COL" || t == "t_LIST",
    L = vector(#x, i, am_js(x[i]));
    return(Str("[", if (#L, strjoin(L, ","), ""), "]")));
  Str("\"", x, "\"");
}

\\ integer roots of a nonzero polynomial in one variable with rational coefficients
am_introots(g) = { my(r = nfroots(, g)); select(z -> denominator(z) == 1, r); }

\\ all integer (a, b) with F(a, b) = m; F a primitive binary form of degree n >= 3 in am_a, am_b, m != 0.
\\ Returns [method, list]. Irreducible: PARI's thue with certified class group and units. Reducible: F = G*H
\\ with coprime G, H; G = d, H = m/d for each divisor d of m; resultants. Errors when there could be
\\ infinitely many solutions (F a constant times a power of a linear form).
am_formsolve(F, m, n) =
{ my(a = 'am_a, b = 'am_b, f = subst(F, b, 1), fa, blocks = List(), res = List(), G, H, R, dv, g, h);
  if (poldegree(f, a) < n, listput(blocks, b^(n - poldegree(f, a))));
  fa = factor(f);
  for (i = 1, matsize(fa)[1],
    my(q = fa[i, 1], dq = poldegree(q, a));
    if (dq >= 1, listput(blocks, (b^dq * subst(q, a, a/b))^fa[i, 2])));
  if (#blocks == 1,
    if (poldegree(f, a) < n || matsize(fa)[1] < 1 || vecsum(fa[, 2]~) > 1 + (poldegree(fa[1, 1], a) == 0), error("am_formsolve: degenerate form"));
    my(rd = am_formred(F, n), tv = thue(thueinit(subst(subst(rd[1], b, 1), a, 'x), 1), m));
    return(["thue", vector(#tv, i, [rd[2][1, 1]*tv[i][1] + rd[2][1, 2]*tv[i][2], rd[2][2, 1]*tv[i][1] + rd[2][2, 2]*tv[i][2]]), am_fc(rd[1], n)]));
  G = blocks[1]; for (i = 2, #blocks, if (poldegree(blocks[i], a) + poldegree(blocks[i], b) < poldegree(G, a) + poldegree(G, b), G = blocks[i]));
  \\ total degree of a block: use the homogeneous degree
  H = F / G;
  dv = divisors(m);
  for (i = 1, #dv, forstep (sg = 1, -1, -2,
    my(d = sg * dv[i], e = m / d, b0s, a0s);
    R = polresultant(G - d, H - e, a);
    if (R == 0, error("am_formsolve: common component"));
    if (poldegree(R, b) < 1, next);
    b0s = am_introots(R);
    for (j = 1, #b0s,
      g = subst(G, b, b0s[j]) - d; h = subst(H, b, b0s[j]) - e;
      if (g != 0, a0s = am_introots(g),
        if (h == 0, error("am_formsolve: infinitely many"));
        a0s = am_introots(h));
      for (k = 1, #a0s, if (subst(g, a, a0s[k]) == 0 && subst(h, a, a0s[k]) == 0, listput(res, [a0s[k], b0s[j]]))))));
  ["factoring", Set(Vec(res)), am_fc(F, n)];
}

\\ coefficients [c_n, ..., c_0] of the binary form sum c_k a^k b^(n-k)
am_fc(F, n) = vector(n + 1, i, polcoef(polcoef(F + 0*'am_a, n + 1 - i, 'am_a) + 0*'am_b, i - 1, 'am_b));

\\ A unimodular change of variables that makes the coefficients of the binary form F (degree n, nonzero
\\ discriminant) small: LLL reduction of the positive definite quadratic form sum_i |a - th_i*b|^2 / |f'(th_i)|^(2/(n-2))
\\ over the roots th_i (Julia; Stoll-Cremona). Returns [G, T] with G(a, b) = F(T[1,1]*a + T[1,2]*b, T[2,1]*a + T[2,2]*b).
\\ Any T in GL2(Z) is valid, so the correctness of what follows does not depend on how good the reduction is.
am_formred(F, n) =
{ my(a = 'am_a, b = 'am_b, T = matid(2), G = F, f, k = 0, U, sz, rts, g11, g12, g22, t);
  for (it = 1, 40,
    k = 0; while (subst(subst(G, a, 1), b, k) == 0, k = if (k > 0, -k, 1 - k));
    if (k, U = [1, 0; k, 1]; G = subst(G, b, b + k*a); T = T * U);
    f = subst(G, b, 1); sz = vecmax(abs(am_fc(G, n)));
    localbitprec(64 + 4 * n * (logint(sz + 1, 2) + 1));
    rts = polroots(f); g11 = 0; g12 = 0; g22 = 0;
    for (i = 1, #rts, t = 1 / abs(subst(deriv(f, a), a, rts[i]))^(2 / (n - 2)); g11 += t; g12 -= t * real(rts[i]); g22 += t * norm(rts[i]));
    U = qflllgram([g11, g12; g12, g22]);
    if (U == matid(2) || U == -matid(2) || abs(U) == [0, 1; 1, 0] && it > 1, break);
    G = subst(subst(G, a, U[1, 1]*'am_c + U[1, 2]*'am_d), b, U[2, 1]*'am_c + U[2, 2]*'am_d);
    G = subst(subst(G, 'am_c, a), 'am_d, b); T = T * U;
    if (vecmax(abs(am_fc(G, n))) >= sz && it > 2, break));
  [G, T];
}

\\ element of K as [r0, r1] = r0 + r1*sqrt(d0)
am_el(K, e) = { my(q = lift(nfbasistoalg(K, e))); [polcoef(q, 0), polcoef(q, 1)]; }
am_id(K, I) = { my(t = idealtwoelt(K, I)); [idealnorm(K, I), am_el(K, t[1]), am_el(K, t[2])]; }

\\ exponent pairs (e, e') modulo p at a split prime q dividing 2s: e + e' = v (mod p), and since the two
\\ factors differ by 2*th, the smaller of the two true exponents is at most t = v_q(2s)
am_qdopts(v, t, p) = { my(L = List()); for (j = 0, min(t, p - 1), listput(L, j % p); listput(L, (v - j) % p)); L = Set(Vec(L)); vector(#L, i, [L[i], (v - L[i]) % p]); }

\\ [X, y] when X is an integer with X^2 + D = M*y^p, else 0
am_qdpt(X, D, M, p) = { my(v, y); if (denominator(X) != 1, return(0)); v = X^2 + D; if (v % M, return(0)); v = v / M; if (v == 0, return([X, 0])); if (ispower(v, p, &y), [X, y], 0); }

am_qd(D, M, p) =
{ my(cf = core(-D, 1), d0 = cf[1], s = cf[2], a = 'am_a, b = 'am_b, K, S, prs = List(), opts, A, cases = List(), sols = List(),
     cyc, gens, U, uinfo, h, w, pt);
  S = factor(abs(2 * D * M))[, 1]~;
  if (d0 == 1,
    \\ Q x Q: x - s = a1*U^p, x + s = a2*V^p
    my(cur = [[1, 1]]);
    for (i = 1, #S, my(q = S[i], v = valuation(M, q) % p, nx = List(), o);
      o = if ((2 * s) % q, if (v, [[0, v], [v, 0]], [[0, 0]]), am_qdopts(v, valuation(2 * s, q), p));
      listput(prs, [q, "split", o]);
      for (j = 1, #cur, for (k = 1, #o, listput(nx, [cur[j][1] * q^o[k][1], cur[j][2] * q^o[k][2]])));
      cur = Vec(nx));
    if (#cur > 400, error("am_qd: too many cases"));
    for (j = 1, #cur, my(a1 = cur[j][1], a2 = cur[j][2], F = a2 * b^p - a1 * a^p, m = 2 * s, c = gcd(a1, a2), r, pts = List());
      if (m % c, listput(cases, [[a1, a2], am_fc(F, p), m, "content", [], []]); next);
      r = am_formsolve(F / c, m / c, p);
      for (k = 1, #r[2], pt = am_qdpt(s + a1 * r[2][k][1]^p, D, M, p); if (pt, listput(sols, pt); listput(pts, pt)));
      listput(cases, [[a1, a2], am_fc(F / c, p), m / c, r[1], r[2], Vec(pts), r[3]]));
    for (i = 0, 1, pt = am_qdpt((-1)^i * s, D, M, p); if (pt, listput(sols, pt))); \\ y = 0, where the valuations above are infinite
    return(["split", D, M, p, s, Vec(prs), Vec(cases), Set(Vec(sols))]));
  K = bnfinit('x^2 - d0, 1);
  if (bnfcertify(K) != 1, error("am_qd: class group not certified"));
  h = K.no; cyc = K.cyc; gens = K.gen; w = K.tu[1];
  \\ the ideals A
  A = [[idealhnf(K, 1), []]];
  for (i = 1, #S, my(q = S[i], dec = idealprimedec(K, q), v = valuation(M, q) % p, o, nx = List(), ty);
    if (#dec == 2,
      ty = "split";
      o = if ((2 * D) % q, if (v, [[0, v], [v, 0]], [[0, 0]]), am_qdopts(v, valuation(2 * s, q), p)),
      if (dec[1].e == 2, ty = "ramified"; o = [[v]],
        ty = "inert"; o = if ((2 * D) % q && v, [], [[(v * (p + 1) / 2) % p]])));
    listput(prs, [q, ty, vector(#dec, j, am_el(K, dec[j].gen[2])), o]);
    for (j = 1, #A, for (k = 1, #o,
      my(I = A[j][1]); for (l = 1, #dec, I = idealmul(K, I, idealpow(K, dec[l], o[k][l])));
      listput(nx, [I, concat(A[j][2], [o[k]])])));
    A = Vec(nx));
  if (#A * if (d0 > 0, p, 1) > 400, error("am_qd: too many cases"));
  \\ units modulo p-th powers
  if (d0 > 0, my(e = K.fu[1]); U = vector(p, j, e^(j - 1)); uinfo = ["real", am_el(K, e), K.reg],
    if (w % p == 0, my(z = K.tu[2]); U = vector(p, j, z^(j - 1)); uinfo = ["roots", am_el(K, z), w],
      U = [Mod(1, K.pol)]; uinfo = ["trivial", [1, 0], w]));
  for (j = 1, #A, my(I = A[j][1], ea = bnfisprincipal(K, I, 0), ks = [[]], ok = 1);
    \\ classes c with p*c = class of A (C in class c: A*C^(-p) principal)
    for (i = 1, #cyc, my(ci = cyc[i], g = gcd(p, ci), nx = List(), k0);
      if (ea[i] % g, ok = 0; break);
      k0 = lift(Mod(ea[i] / g, ci / g) / Mod(p / g, ci / g));
      for (l = 1, #ks, for (t = 0, g - 1, listput(nx, concat(ks[l], [k0 + t * ci / g]))));
      ks = Vec(nx));
    if (!ok, listput(cases, [A[j][2], am_id(K, I), Vec(ea), "noclass"]); next);
    for (l = 1, #ks, my(C = idealhnf(K, 1), pr, ga, Hm, w1, w2);
      for (i = 1, #cyc, C = idealmul(K, C, idealpow(K, gens[i], ks[l][i])));
      if (#cyc, C = idealred(K, C); C = idealmul(K, C, denominator(C)));
      pr = bnfisprincipal(K, idealmul(K, I, idealpow(K, C, -p)), 3);
      if (pr[1] != 0, error("am_qd: class computation inconsistent"));
      ga = nfbasistoalg(K, pr[2]);
      if (idealhnf(K, ga) != idealmul(K, I, idealpow(K, C, -p)), error("am_qd: generator check failed"));
      Hm = idealhnf(K, C); w1 = nfbasistoalg(K, Hm[, 1]); w2 = nfbasistoalg(K, Hm[, 2]);
      for (t = 1, #U, my(E = lift(ga * U[t] * (w1 * a + w2 * b)^p), A0 = polcoef(E, 0, 'x), A1 = polcoef(E, 1, 'x), Lc, F, m, c, r, pts = List(), head);
        Lc = denominator(am_fc(A1, p)); F = Lc * A1; m = Lc * s; c = content(am_fc(F, p));
        head = [A[j][2], am_id(K, I), ks[l], am_id(K, C), am_el(K, ga), t - 1, am_el(K, w1), am_el(K, w2)];
        if (m % c, listput(cases, concat(head, [am_fc(F, p), m, "content", [], []])); next);
        F = F / c; m = m / c;
        r = am_formsolve(F, m, p);
        for (k = 1, #r[2], pt = am_qdpt(subst(subst(A0, a, r[2][k][1]), b, r[2][k][2]), D, M, p); if (pt, listput(sols, pt); listput(pts, pt)));
        listput(cases, concat(head, [am_fc(F, p), m, r[1], r[2], Vec(pts), r[3], am_fc(A0, p)])))));
  ["field", D, M, p, d0, s, [h, cyc, vector(#gens, i, am_id(K, gens[i]))], uinfo, Vec(prs), Vec(cases), Set(Vec(sols)), K.disc];
}

\\ ---------------------------------------------------------------------------------------------------------
\\ Descent on genus-1 covers (Cohen, Number Theory I, sections 6.4.4, 6.5.3, 6.6): three families whose rational
\\ points are read off from the Mordell-Weil group of an elliptic curve.
\\   am_q4(a, b, c):  w^2 = a x^4 + b x^2 y^2 + c y^4            (2-descent map on Y^2 = X^3 + b X^2 + a c X)
\\   am_dc(a, b, c):  a x^3 + b y^3 + c z^3 = 0                  (3-descent map on Y^2 = X^3 + (4abc)^2)
\\   am_fq(c):        x^4 + y^4 = c over Q                       (rank-0 covers; descent in Z[zeta_8])
\\ Each returns a vector for am_js. Every solution listed is checked by substitution here, and again by the page.
\\ ---------------------------------------------------------------------------------------------------------

\\ a representative of the class of the nonzero rational r modulo n-th powers (n = 2 or 3): an integer free of n-th
\\ powers of primes below 2^20 (for display; classes are compared with am_ispow)
am_cls(r, n) =
{ my(v = 1, w = [numerator(r), denominator(r)]);
  for (j = 1, 2, my(f = factor(abs(w[j]), 2^20)); \\ trial division only: a large composite cofactor is left as it is
    for (i = 1, matsize(f)[1], my(e = f[i, 2] % n); if (j == 2 && e, e = n - e); v *= f[i, 1]^e));
  if (n == 2 && r < 0, -v, v);
}
\\ is the nonzero rational q an n-th power in Q (n = 2 or 3)?
am_ispow(q, n) = if (n == 2 && q < 0, 0, ispower(abs(numerator(q)), n) && ispower(denominator(q), n));

\\ Mordell-Weil data of the integral curve E through its minimal model: am_mw's vector with the points moved back to E
am_mwmin(E) =
{ my(ch, Em = ellminimalmodel(E, &ch), m = am_mw(Em));
  m[4] = vector(#m[4], i, ellchangepointinv(m[4][i], ch));
  m;
}

\\ Rank and points of the integral curve E for a descent map modulo a prime <= B (computed on the minimal model, points
\\ moved back): [status, lo, hi, V, notes, lf]. status 1: the rank is #V, proven (2-descent, or the L-function when
\\ lf = 1), and the subgroup generated by V and the torsion has index prime to every prime <= B, so that V and the
\\ torsion generate E(Q)/pE(Q) for those p. status 0: lo <= rank <= hi, V = independent points found.
am_mwp(E, B) =
{ my(ch, Em = ellminimalmodel(E, &ch), v = ellrank(Em), hi = v[2], V = v[4], notes = List(), ar = -1, Lv, lf = 0);
  for (e = 1, 2, if (#V >= hi, break); v = ellrank(Em, e, V); hi = min(hi, v[2]); V = v[4]);
  if (#V < hi,
    iferr(Lv = ellanalyticrank(Em); ar = Lv[1], err, ar = -1);
    if (ar == 0, lf = 1; listput(notes, Str("2-descent alone gives rank <= ", hi, "; L(E,1) = ", precision(Lv[2], 19), " is not 0, so the rank is 0 (Kolyvagin)")); hi = 0; V = []);
    if (ar == 1 && hi >= 1, lf = 1; listput(notes, Str("2-descent alone gives rank <= ", hi, "; L(E,s) has a simple zero at s = 1, so the rank is 1 (Gross-Zagier, Kolyvagin)")); hi = 1; if (#V > 1, V = [V[1]])));
  if (#V == hi && #V, V = ellsaturation(Em, V, B));
  [#V == hi, #V, hi, vector(#V, i, ellchangepointinv(V[i], ch)), Vec(notes), lf];
}

\\ am_mwp, and when the L-function shows rank 1 but no point of infinite order was found, a Heegner point (ellheegner;
\\ its height can be in the hundreds, far beyond any search). Same return value.
am_mwph(E, B) =
{ my(m = am_mwp(E, B), ch, Em, P);
  if (m[2] == 0 && m[3] == 1 && m[6],
    Em = ellminimalmodel(E, &ch);
    iferr(P = ellheegner(Em);
      if (ellorder(Em, P) == 0,
        P = ellsaturation(Em, [P], B);
        m[1] = 1; m[2] = 1; m[4] = [ellchangepointinv(P[1], ch)];
        m[5] = concat(m[5], ["the point of infinite order was computed as a Heegner point"])), err, 0));
  m;
}

\\ sum of n[i]*G[i] on E
am_comb(E, G, n) = { my(P = [0]); for (i = 1, #G, if (n[i], P = elladd(E, P, ellmul(E, G[i], n[i])))); P; }

\\ w^2 = a x^4 + b x^2 y^2 + c y^4 with a*c*(b^2 - 4ac) != 0. E: Y^2 = X(X^2 + bX + ac), alpha(P) = X(P) modulo squares
\\ (alpha(O) = 1, alpha((0,0)) = ac). A solution (M : e : N) with gcd(M, e) = 1 is the point (a M^2/e^2, a M N/e^3),
\\ so the solutions are the points P with alpha(P) = a. Returns
\\ ["q4", a, b, c, status, lo, hi, V, torsion structure, torsion generators, classes of V and of the torsion generators,
\\  class of a, in image (0/1), solutions [M, e, N], notes, complete (1 when the list of solutions is proven complete)]
am_q4(a, b, c) =
{ my(E = ellinit([0, b, 0, a*c, 0]), m = am_mwph(E, 3), V = m[4], T = elltors(E), G, tgt = am_cls(a, 2), cl, is, cls, in = 0, sols = List(), tors, L, r = #V, seen = List());
  cl = (P -> if (#P < 2, 1, P[1] == 0, a*c, P[1]));
  is = (P -> am_ispow(cl(P) / a, 2));
  G = concat(V, T[3]); cls = vector(#G, i, am_cls(cl(G[i]), 2));
  forvec (n = vector(#G, i, [0, 1]), if (is(am_comb(E, G, n)), in = 1; break));
  if (in,
    tors = am_torsion(E); L = if (r == 0, 0, r == 1, 4, r == 2, 2, 1);
    forvec (n = vector(r, i, [-L, L]),
      my(P0 = am_comb(E, V, n));
      for (t = 1, #tors, my(P = elladd(E, P0, tors[t]), M, e, N, t2, s);
        if (!is(P), next);
        if (#P < 2, M = 1; e = 0; N = sqrtint(a),
          P[1] == 0, M = 0; e = 1; N = sqrtint(c),
          t2 = P[1] / a; s = sqrtint(numerator(t2)) / sqrtint(denominator(t2)); M = numerator(s); e = denominator(s); N = abs(P[2] * e^3 / (a * M)));
        if (N^2 != a*M^4 + b*M^2*e^2 + c*e^4 || gcd(M, e) != 1, error("am_q4: a point did not give a solution"));
        if (!setsearch(Set(Vec(seen)), [M, e]) && #digits(max(M, e)) <= 80, listput(seen, [M, e]); listput(sols, [M, e, N]))));
    sols = vecsort(Vec(sols), (u, v) -> cmp(max(u[1], u[2]), max(v[1], v[2])));
    if (#sols > 12, sols = sols[1..12]),
    sols = []);
  ["q4", a, b, c, m[1], m[2], m[3], V, T[2], T[3], cls, tgt, in, sols, m[5], (m[3] == 0) || (!in && m[1] >= 1), m[6]];
}

\\ a x^3 + b y^3 + c z^3 = 0 (abc != 0). E: Y^2 = X^3 + k^2, k = 4abc, T = (0, k) of order 3,
\\ alpha(P) = Y(P) - k modulo cubes (alpha(O) = 1, alpha(T) = 4k^2). phi(x, y, z) = (-k x y z : -k (b y^3 - c z^3) : a x^3)
\\ maps the cubic to E, and its image is the set of P with alpha(P) = b/c (Cohen, Proposition 6.4.15); the preimage of
\\ P = (X, Y) with Y - k = (b/c) l^3 is (2bc l : -c X : b l^2).
am_dc(a, b, c) =
{ my(k = 4*a*b*c, E = ellinit([0, 0, 0, 0, k^2]), m = am_mwph(E, 3), V = m[4], T = elltors(E), G, tgt = am_cls(b/c, 3), cl, is, cls, in = 0, sols = List(), tors, L, r = #V, seen = List(), cube);
  cl = (P -> if (#P < 2, 1, P[1] == 0 && P[2] == k, 4*k^2, P[2] - k));
  is = (P -> am_ispow(cl(P) * c / b, 3));
  cube = (q -> my(n = numerator(q), d = denominator(q), u, v); if (ispower(abs(n), 3, &u) && ispower(d, 3, &v), sign(n) * u / v, error("am_dc: not a cube")));
  G = concat(V, T[3]); cls = vector(#G, i, am_cls(cl(G[i]), 3));
  forvec (n = vector(#G, i, [0, 2]), if (is(am_comb(E, G, n)), in = 1; break));
  if (in,
    tors = am_torsion(E); L = if (r == 0, 0, r == 1, 4, r == 2, 2, 1);
    forvec (n = vector(r, i, [-L, L]),
      my(P0 = am_comb(E, V, n));
      for (t = 1, #tors, my(P = elladd(E, P0, tors[t]), s, l, g);
        if (!is(P), next);
        if (#P < 2, s = [0, -cube(c/b), 1],
          P[1] == 0 && P[2] == k, s = [-cube(b/a), 1, 0],
          l = cube((P[2] - k) * c / b); s = [2*b*c*l, -c*P[1], b*l^2]);
        s = s * denominator(s); s = s / content(s); if (s[1] < 0 || (s[1] == 0 && s[2] < 0), s = -s);
        if (a*s[1]^3 + b*s[2]^3 + c*s[3]^3 != 0, error("am_dc: a point did not give a solution"));
        if (!setsearch(Set(Vec(seen)), s) && #digits(vecmax(abs(s))) <= 1500, listput(seen, s); listput(sols, s))));
    sols = vecsort(Vec(sols), (u, v) -> cmp(vecmax(abs(u)), vecmax(abs(v))));
    if (#sols > 12, sols = sols[1..12]);
    \\ a solution with x, y, z > 0, when the signs of a, b, c allow one and none is among the small ones: the points
    \\ n*V[1] + torsion are dense in the real curve (one component), so some of them land on the positive arc. Real
    \\ elliptic logarithms say which n (the class of n*V[1] + T depends only on n mod 3); that point is then computed
    \\ exactly. Its coordinates have about n^2 times the digits of V[1]'s.
    if (r >= 1 && !(a*b > 0 && b*c > 0) && !#select(s -> s[1]*s[2] > 0 && s[2]*s[3] > 0, sols),
      my(z = ellpointtoz(E, V[1]), zt = vector(#tors, t, if (#tors[t] < 2, 0, ellpointtoz(E, tors[t]))), found = 0, crt = (q -> sign(q) * abs(q)^(1/3)));
      for (n = 1, 12, forstep (sg = 1, -1, -2, for (t = 1, #tors,
        my(Q, l, s, P);
        if (found || !is(elladd(E, ellmul(E, V[1], (sg*n) % 3), tors[t])), next);
        Q = ellztopoint(E, sg*n*z + zt[t]); if (#Q < 2, next); Q = real(Q);
        l = crt((Q[2] - k) * c / b); s = [2*b*c*l, -c*Q[1], b*l^2];
        if (!(s[1]*s[2] > 0 && s[2]*s[3] > 0), next);
        P = elladd(E, ellmul(E, V[1], sg*n), tors[t]); if (#P < 2 || (P[1] == 0 && P[2] == k), next);
        l = cube((P[2] - k) * c / b); s = [2*b*c*l, -c*P[1], b*l^2];
        s = s * denominator(s); s = s / content(s); if (s[1] < 0, s = -s);
        if (a*s[1]^3 + b*s[2]^3 + c*s[3]^3 != 0, error("am_dc: a point did not give a solution"));
        if (s[1]*s[2] > 0 && s[2]*s[3] > 0, sols = concat(sols, [s]); found = 1))))),
    sols = []);
  ["dc", a, b, c, m[1], m[2], m[3], V, T[2], T[3], cls, tgt, in, sols, m[5], (m[3] == 0) || (!in && m[1] >= 1), m[6]];
}

\\ ---- x^4 + y^4 = c over Q, c >= 1 an integer free of fourth powers ----
\\ rational x with x^n = q, or 0 when there is none (q > 0)
am_qroot(q, n) = { my(u, v); if (q > 0 && ispower(numerator(q), n, &u) && ispower(denominator(q), n, &v), u / v, 0); }

\\ the rational points of x^4 + y^4 = c that map to the given points of E_c: Y^2 = X^3 - cX under (x, y) -> (-x^2, x y^2)
am_fqE(c, pts) =
{ my(L = List());
  for (i = 1, #pts, my(P = pts[i], x, y);
    if (#P < 2, next);
    if (P[1] == 0, y = am_qroot(c, 4); if (y, listput(L, [0, y]); listput(L, [0, -y])); next);
    x = am_qroot(-P[1], 2); if (!x, next);
    forstep (sg = 1, -1, -2, y = am_qroot(P[2] / (sg * x), 2); if (y && x^4 + y^4 == c, listput(L, [sg * x, y]); listput(L, [sg * x, -y]))));
  Set(Vec(L));
}
\\ the same for F_c: Y^2 = X^3 + c^2 X under (x, y) -> (c x^2/y^2, c^2 x/y^3); the points with y = 0 are added
am_fqF(c, pts) =
{ my(L = List(), x0 = am_qroot(c, 4));
  if (x0, listput(L, [x0, 0]); listput(L, [-x0, 0]));
  for (i = 1, #pts, my(P = pts[i], s, y);
    if (#P < 2, next);
    if (P[1] == 0, if (x0, listput(L, [0, x0]); listput(L, [0, -x0])); next);
    s = am_qroot(P[1] / c, 2); if (!s, next);
    y = am_qroot(c / (s^4 + 1), 4); if (!y, next);
    \\ Y = c^2 s / y^2 for x = s y: the sign of Y is the sign of s
    if (P[2] < 0, s = -s);
    listput(L, [s * y, y]); listput(L, [-s * y, -y]));
  Set(Vec(L));
}

\\ Descent in Z[z], z = zeta_8 (Bremner-Morton; Cohen, Proposition 6.6.8). Let x, y, w be coprime integers with
\\ x^4 + y^4 = c w^4, c == 1 or 2 (mod 16), every odd prime factor of c == 1 (mod 8). Then w is odd, and
\\ x + z y = g * al^4 with g = u * (1 + z)^(v_2(c)) * prod over p | c of pi_p^(v_p(c)), pi_p one of the four primes above
\\ p and u a unit modulo fourth powers (u = z^j * eps^k, 0 <= j, k <= 3, eps = 1 + z - z^3). For each such g three
\\ necessary conditions are tested, and the equation has no solution when every g fails one of them:
\\   modulo 8: some al^4 (al odd) makes g*al^4 == x + z y with x + y of the parity forced by c;
\\   modulo 3: some al^4 makes g*al^4 == x + z y with (x, y) != (0, 0);
\\   modulo p | c: with r the root of r^4 = -1 at which g vanishes, x = -r y, and x + r^j y = g(r^j) * f_j^4 for
\\   j = 3, 5, 7, so (r^3 - r) y / g(r^3), -2 r y / g(r^5), -(r^3 + r) y / g(r^7) are fourth powers for one y != 0.
\\ Returns 0 when not applicable, else [k, rows]: rows[i] = [g0 coefficients, reasons of the 16 unit multiples]
\\ (reason 8, 3 or the prime p; 0 = passed every test), g0 the product of the chosen primes.
am_bm4 = 0;
am_bmsets() =
{ my(z = 'z, S8 = List(), S3 = List(), co = (g -> my(h = lift(Mod(g, z^4 + 1))); vector(4, i, polcoef(h, i - 1))));
  if (am_bm4, return(am_bm4));
  \\ fourth powers modulo 8 of the al with odd coefficient sum (the al prime to 1 + z), and all fourth powers modulo 3
  forvec (v = vector(4, i, [0, 1]), if (vecsum(v) % 2, my(al = Mod(v[1] + v[2]*z + v[3]*z^2 + v[4]*z^3, z^4 + 1));
    forvec (w = vector(4, i, [0, 3]), my(be = al + 2 * Mod(w[1] + w[2]*z + w[3]*z^2 + w[4]*z^3, z^4 + 1)); listput(S8, co(be^4) % 8))));
  forvec (v = vector(4, i, [0, 2]), my(al = Mod(v[1] + v[2]*z + v[3]*z^2 + v[4]*z^3, z^4 + 1)); listput(S3, co(al^4) % 3));
  am_bm4 = [Set(Vec(S8)), Set(Vec(S3))];
}
am_bm(c) =
{ my(z = 'z, f = factor(c), K, eps, S, L = List(), n, rows = List(), all = 1, co, mul, e2 = valuation(c, 2), odd);
  if (c % 16 != 1 && c % 16 != 2, return(0));
  for (i = 1, matsize(f)[1], if (f[i, 1] > 2 && (f[i, 1] % 8 != 1 || f[i, 2] > 3), return(0)));
  K = bnfinit(z^4 + 1, 1); if (K.no != 1 || bnfcertify(K) != 1, error("am_bm: class number"));
  S = am_bmsets(); eps = Mod(1 + z - z^3, z^4 + 1);
  co = (g -> my(h = lift(g)); vector(4, i, polcoef(h, i - 1)));
  for (i = 1, matsize(f)[1], my(p = f[i, 1]); if (p > 2, my(dec = idealprimedec(K, p));
    if (#dec != 4, error("am_bm: splitting"));
    listput(L, [p, f[i, 2], vector(4, j, my(pr = bnfisprincipal(K, dec[j])); if (pr[1] != 0, error("am_bm: not principal")); nfbasistoalg(K, pr[2]))])));
  n = #L; odd = (e2 == 0);
  forvec (ix = vector(n, i, [1, 4]),
    my(g0 = Mod(1 + z, z^4 + 1)^e2, why = vector(16));
    for (i = 1, n, g0 *= L[i][3][ix[i]]^L[i][2]);
    if (abs(polresultant(lift(g0), z^4 + 1)) != c, error("am_bm: norm"));
    for (j = 0, 3, for (kk = 0, 3,
      my(g = g0 * Mod(z, z^4 + 1)^j * eps^kk, v = co(g), ok, r0 = 0);
      \\ modulo 8
      ok = 0;
      for (s = 1, #S[1], my(h = co(g * Mod(Pol(Vecrev(S[1][s]), z), z^4 + 1)) % 8);
        if (h[3] == 0 && h[4] == 0 && if (odd, (h[1] + h[2]) % 2 == 1, h[1] % 2 == 1 && h[2] % 2 == 1), ok = 1; break));
      if (!ok, why[4*j + kk + 1] = 8; next);
      \\ modulo 3
      ok = 0;
      for (s = 1, #S[2], my(h = co(g * Mod(Pol(Vecrev(S[2][s]), z), z^4 + 1)) % 3);
        if (h[3] == 0 && h[4] == 0 && (h[1] || h[2]), ok = 1; break));
      if (!ok, why[4*j + kk + 1] = 3; next);
      \\ modulo the primes dividing c
      for (i = 1, n, my(p = L[i][1], rt = polrootsmod(z^4 + 1, p), r = 0, nz = 0, ev, t3, t5, t7, q4);
        ev = (rr -> Mod(subst(lift(g), z, lift(rr)), p));
        for (t = 1, 4, if (ev(rt[t]) == 0, nz++; r = rt[t]));
        if (nz != 1, r0 = p; break);
        t3 = ev(r^3); t5 = ev(r^5); t7 = ev(r^7);
        if (t3 == 0 || t5 == 0 || t7 == 0, r0 = p; break);
        q4 = (u -> u^((p - 1) / 4));
        t3 = q4((r^3 - r) / t3); t5 = q4(-2 * r / t5); t7 = q4(-(r^3 + r) / t7);
        if (t3 != t5 || t5 != t7, r0 = p; break));
      why[4*j + kk + 1] = r0; if (!r0, all = 0)));
    listput(rows, [co(g0), why]));
  [all, Vec(rows)];
}

\\ ["fq", c, method, points, data...]. method:
\\   "E0", "F0":  E_c or F_c has rank 0 by 2-descent; points = all rational points (proven complete)
\\   "bm":        the descent in Z[zeta_8] excludes every case: no rational point
\\   "E0L", "F0L": rank 0 through L(E, 1) != 0; points complete
\\   "dem":       rank of E_c is at most 1 (proven), so no point by Dem'yanenko's theorem (c >= 3)
\\   "open":      none of these applies
\\ then [rank bounds of E_c], [rank bounds of F_c], torsion points used, the rows of am_bm, notes
am_fq(c, deep = 1) =
{ my(Ec = ellinit([0, 0, 0, -c, 0]), Fc = ellinit([0, 0, 0, c^2, 0]), rE = ellrank(Ec), rF = ellrank(Fc), bm = 0, mE, mF, notes = []);
  if (rF[2] == 0, return(["fq", c, "F0", am_fqF(c, am_torsion(Fc)), [0, 0], [rE[1], rE[2]], am_torsion(Fc), [], []]));
  if (rE[2] == 0, return(["fq", c, "E0", am_fqE(c, am_torsion(Ec)), [0, 0], [rF[1], rF[2]], am_torsion(Ec), [], []]));
  bm = am_bm(c);
  if (bm && bm[1], return(["fq", c, "bm", [], [rE[1], rE[2]], [rF[1], rF[2]], [], bm[2], []]));
  if (!deep, return(["fq", c, "open", [], [rE[1], rE[2]], [rF[1], rF[2]], [], if (bm, bm[2], []), []]));
  mF = am_mwmin(Fc);
  if (mF[3] == 0, return(["fq", c, "F0L", am_fqF(c, am_torsion(Fc)), [rE[1], rE[2]], [0, 0], am_torsion(Fc), if (bm, bm[2], []), mF[5]]));
  mE = am_mwmin(Ec);
  if (mE[3] == 0, return(["fq", c, "E0L", am_fqE(c, am_torsion(Ec)), [0, 0], [mF[2], mF[3]], am_torsion(Ec), if (bm, bm[2], []), mE[5]]));
  if (mE[3] <= 1 && c >= 3, return(["fq", c, "dem", [], [mE[2], mE[3]], [mF[2], mF[3]], [], if (bm, bm[2], []), mE[5]]));
  ["fq", c, "open", [], [mE[2], mE[3]], [mF[2], mF[3]], [], if (bm, bm[2], []), concat(mE[5], mF[5])];
}

\\ A x^4 + A y^4 = B with B/A = p/q > 0 in lowest terms: (q x)^4 + (q y)^4 = p q^3 = c0 m^4 with c0 free of fourth
\\ powers. am_fq(c0) with m and q appended: the rational solutions are (m/q) times those of x^4 + y^4 = c0.
am_fq2(p, q, deep = 1) =
{ my(c1 = p * q^3, f = factor(c1), m = 1);
  for (i = 1, matsize(f)[1], m *= f[i, 1]^(f[i, 2] \ 4));
  concat(am_fq(c1 / m^4, deep), [m, q]);
}

\\ ---------------------------------------------------------------------------------------------------------
\\ Rank, generators and (when ip = 1) integral points of the curve with a-invariants a (an integral model), for the
\\ Analyzer's automatic run on a cubic that no table settles. Returns
\\   ["er", status, lo, hi, V, notes, lf, ipdone, xs, #torsion]
\\ status as am_mw (ip = 1: 2 = V is a proven basis modulo torsion) or as am_mwp (ip = 0: 1 = rank proven and V
\\ saturated at 2 and 3). lf = 1 when the rank rests on the L-function (Kolyvagin, Gross-Zagier). ipdone = 1: xs is
\\ the proven list of x-coordinates of all integral points of this model (elliptic logarithms, am_intpts).
\\ ---------------------------------------------------------------------------------------------------------
am_er(a, ip = 0) =
{ my(E = ellinit(a), m, xs = [], done = 0, lf = 0);
  if (ip,
    m = am_mw(E);
    if (m[1] == 2 && m[2] == m[3], iferr(xs = am_intpts(E, m[4]); done = 1, err, xs = []; done = 0)),
    m = am_mwph(E, 3));
  for (i = 1, #m[5], if (#strsplit(m[5][i], "Kolyvagin") > 1, lf = 1));
  ["er", m[1], m[2], m[3], vector(#m[4], i, [m[4][i][1], m[4][i][2]]), m[5], lf, done, xs, elltors(E)[1]];
}

\\ The congruent number curve y^2 = x^3 - n^2 x for the Analyzer's automatic run:
\\ ["cn", n, status, lo, hi, V, notes, lf] as am_mwph (V saturated at 2 when the rank is proven).
am_cn(n) = { my(m = am_mwph(ellinit([0, 0, 0, -n^2, 0]), 2)); ["cn", n, m[1], m[2], m[3], vector(#m[4], i, [m[4][i][1], m[4][i][2]]), m[5], m[6]]; }

\\ Integral points (U, W) of W^2 = a U^4 + b U^2 + c (a c (b^2 - 4 a c) != 0): the map X = a U^2, Y = a U W sends them to
\\ integral points of E: Y^2 = X^3 + b X^2 + a c X, so they are among the integral points of E with X/a a square.
\\ Returns ["eq4", status, lo, hi, V, notes, lf, done, pts] as am_er; pts = all [U, W] with U >= 0, W >= 0 when done = 1.
am_eq4(a, b, c) =
{ my(E = ellinit([0, b, 0, a*c, 0]), m, xs = [], done = 0, lf = 0, L = List(), u, w, q);
  m = am_mw(E);
  if (m[1] == 2 && m[2] == m[3], iferr(xs = am_intpts(E, m[4]); done = 1, err, xs = []; done = 0));
  for (i = 1, #m[5], if (#strsplit(m[5][i], "Kolyvagin") > 1, lf = 1));
  for (i = 1, #xs,
    if (xs[i] % a == 0 && (xs[i] / a) >= 0 && issquare(xs[i] / a, &u),
      q = a*u^4 + b*u^2 + c; if (q >= 0 && issquare(q, &w), listput(L, [u, w]))));
  ["eq4", m[1], m[2], m[3], vector(#m[4], i, [m[4][i][1], m[4][i][2]]), m[5], lf, done, Set(Vec(L)), elltors(E)[1]];
}
