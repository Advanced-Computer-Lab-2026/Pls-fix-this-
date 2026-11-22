// Rules: pure business functions with no database access

// The wallet pays for extra credit hours, which only advising students register for
export function mayHaveWallet(user) {
  return user?.role === 'student' && user.studentType === 'advising';
}

// Money can be added to any wallet that is not frozen, including one that does not exist yet (the
// first credit creates it)
export function mayReceiveTopUp(wallet) {
  return wallet?.status !== 'frozen';
}

const pounds = (piasters) =>
  (piasters / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Req 91: why this wallet cannot pay the whole amount (split payments are not allowed), or null
export function debitProblem(wallet, amount) {
  if (!wallet) return 'You have no wallet balance yet. Top up your wallet or pay by card.';
  if (wallet.status === 'frozen') return 'Your wallet is frozen, so it cannot pay. Pay by card instead.';
  if (wallet.balance < amount) {
    return `Your wallet balance (${pounds(wallet.balance)} EGP) is less than the amount due (${pounds(amount)} EGP). Top up or pay by card.`;
  }
  return null;
}
