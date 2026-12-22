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
  },
  adminWarning: {
    questionBankExhausted: (days: number) =>
      `Đã dùng hết câu hỏi chưa ra trong ${days} ngày qua, game đang lặp lại câu cũ nhất. Hãy thêm câu hỏi trước buổi live sau.`,
  },
  toast: {
    follow: (nickname: string) => `${nickname} vừa theo dõi kênh`,
    joined: (nickname: string, catName: string) => `${nickname} vào đội ${catName}`,
    switched: (nickname: string, catName: string) => `${nickname} chuyển sang đội ${catName}`,
  },
} as const;
