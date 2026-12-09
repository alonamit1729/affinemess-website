\\ am.gp: Mordell-Weil bases with proof and integral points on elliptic curves over Q, for PARI/GP.
\\ Part of the Diophantine Analyzer (affinemess.com). GPL v2 or later, like PARI and like Sage, whose
\\ integral_points() (Mardaus, Nagel, Cremona 2008; Cohen, Number Theory I, section 8.7) am_intpts follows.
\\ Differences from Sage: real precision follows the size of the numbers (Sage works with 53 bits throughout),
\\ and a failed LLL step is retried with a larger scale instead of being papered over.

am_version = "1";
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
