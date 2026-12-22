const formatScore = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/**
 * Viewer-facing Vietnamese strings. Code references keys only; never put
 * Vietnamese text directly in logic.
 */
export const vi = {
  aiLabel: 'Mèo do AI tạo',
  joinHint: 'Comment 1, 2, 3 hoặc 4 để vào đội',
  members: (n: number) => `${n} thành viên`,
  viewers: (n: number) => `${n} người xem`,
  session: {
    lobby: 'Sắp bắt đầu! Comment 1, 2, 3 hoặc 4 để vào đội',
  },
  round: {
    title: (n: number) => `Câu ${n}`,
    answerHint: 'Comment A, B, C hoặc D để trả lời',
    answered: (n: number) => `${n} đã trả lời`,
    correctAnswer: (letter: string) => `Đáp án đúng: ${letter}`,
    correctPlayers: (names: string[], others: number) =>
      others > 0
        ? `Trả lời đúng: ${names.join(', ')} và ${others} bạn khác`
        : `Trả lời đúng: ${names.join(', ')}`,
    nobodyCorrect: 'Chưa ai trả lời đúng câu này',
    teamScore: (score: number) => `+${formatScore(score)}`,
    comeback: 'Lội ngược dòng',
    winner: (catName: string) => `${catName} thắng vòng này!`,
    noWinner: 'Vòng này không có đội thắng',
  },
  leaderboard: {
    title: 'Bảng xếp hạng',
    teamScore: (score: number) => `${formatScore(score)} điểm`,
    playersTitle: 'Top người chơi',
    playerPoints: (points: number) => `${points} điểm`,
  },
  toast: {
    follow: (nickname: string) => `${nickname} vừa theo dõi kênh`,
    joined: (nickname: string, catName: string) => `${nickname} vào đội ${catName}`,
    switched: (nickname: string, catName: string) => `${nickname} chuyển sang đội ${catName}`,
  },
} as const;
