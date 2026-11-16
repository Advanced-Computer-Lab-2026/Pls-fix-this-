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
