// Rules: pure business functions with no database access

// The wallet pays for extra credit hours, which only advising students register for
export function mayHaveWallet(user) {
  return user?.role === 'student' && user.studentType === 'advising';
}
