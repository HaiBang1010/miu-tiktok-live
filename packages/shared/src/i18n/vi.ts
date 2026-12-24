const formatScore = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/**
 * Viewer-facing Vietnamese strings. Code references keys only; never put
 * Vietnamese text directly in logic.
 */
export const vi = {
  gameName: 'Miu Arena',
  aiLabel: 'Mèo do AI tạo',
  joinHint: 'Comment 1, 2, 3 hoặc 4 để vào đội',
  /** Chat commands viewers type; matched without regard to case or surrounding spaces. */
  commands: {
    score: '!diem',
    menu: '!thucdon',
  },
  members: (n: number) => `${n} thành viên`,
  /** A viewer TikTok sends with neither a nickname nor a handle, named after the end of their user id. */
  unnamedViewer: (idDigits: string) => `Khách ${idDigits}`,
  catLevel: (level: number) => `Cấp ${level}`,
  viewers: (n: number) => `${n} người xem`,
  /** Above the joining instructions while the host has opened the lobby. */
  lobbyTitle: 'Sắp bắt đầu!',
  session: {
    paused: 'Tạm dừng, chờ chút nhé',
    /** One or more session winners (a tie is shared). */
    winners: (catNames: string[]) =>
      catNames.length > 1
        ? `Đồng vô địch: ${catNames.join(', ')}!`
        : `${catNames.join('')} vô địch buổi live!`,
    noWinner: 'Buổi live này chưa có đội vô địch',
  },
  round: {
    title: (n: number) => `Câu ${n}`,
    answerHint: 'Comment A, B, C hoặc D để trả lời',
    fillInHint: (guesses: number) =>
      `Comment đáp án để trả lời · mỗi người đoán tối đa ${guesses} lần`,
    answered: (n: number) => `${n} đã trả lời`,
    correctAnswer: (answer: string) => `Đáp án đúng: ${answer}`,
    /** Before the fastest correct players' nicknames at reveal. */
    fastest: 'Nhanh nhất:',
    moreCorrect: (n: number) => `+${n} bạn`,
    teamScore: (score: number) => `+${formatScore(score)}`,
    comeback: 'Lội ngược dòng',
    winner: (catName: string) => `${catName} thắng vòng này!`,
    noWinner: 'Vòng này không có đội thắng',
  },
  leaderboard: {
    /** Team session score or player points; the panel title says they are points. */
    points: (score: number) => formatScore(score),
    roundsWon: (n: number) => `🏆 ${n}`,
  },
  summary: {
    teamScore: (score: number) => `${formatScore(score)} điểm`,
    expGained: (exp: number) => `+${exp} EXP`,
    /** On the team's row, which already names the cat; short enough for one 36px line in the level-up column. */
    levelUp: (level: number, newOutfit: boolean) => (newOutfit ? `Cấp ${level} · đồ mới!` : `Lên cấp ${level}!`),
    playersTitle: 'Top',
  },
  /** The head keeper page of the waiting screen and the summary. */
  headKeeper: {
    title: 'Sen chính tuần này',
    /** A line reads "Miu Cam · Lan · 23 câu đúng", or "Miu Cam · chưa có" with no head keeper. */
    separator: ' · ',
    correctAnswers: (n: number) => `${n} câu đúng`,
    none: 'chưa có',
  },
  adminWarning: {
    streamEnded: 'Live đã dừng, bấm End để lưu EXP',
    audioBlocked:
      'Overlay đang bị chặn âm thanh nên người xem không nghe thấy nhạc và hiệu ứng. Hãy click vào browser source (trong LIVE Studio/OBS chọn Interact) để bật âm thanh.',
    questionBankExhausted: (days: number) =>
      `Đã dùng hết câu hỏi chưa ra trong ${days} ngày qua, game đang lặp lại câu cũ nhất. Hãy thêm câu hỏi trước buổi live sau.`,
  },
  /** The bridge's connection status and restart button (admin panel). */
  bridgeStatus: {
    connected: 'đã kết nối',
    disconnected: 'mất kết nối',
    notLive: 'kênh chưa live',
    reconnecting: 'đang kết nối lại',
    error: 'đã dừng thử kết nối lại',
    attempt: (attempt: number, maxAttempts: number) => `lần ${attempt}/${maxAttempts}`,
    gaveUp: 'Bridge đã dừng thử kết nối lại. Kiểm tra kênh đang live và mạng, rồi bấm Kết nối lại.',
    restart: 'Kết nối lại',
  },
  /** Admin's gift simulator. */
  giftSimulator: {
    /** Many fake viewers send random gifts at once, to test the care action queues. */
    rain: 'Mưa quà',
  },
  /** The host's audio controls (admin panel). */
  audioControls: {
    title: 'Âm thanh',
    music: 'Nhạc nền',
    masterVolume: 'Âm lượng tổng',
    percent: (volume: number) => `${Math.round(volume * 100)}%`,
  },
  /** The startup prompt for a session that was never ended (admin panel). */
  unfinishedSession: {
    title: 'Còn phiên chưa End',
    detail: (startedAt: number, rounds: number) =>
      `Phiên bắt đầu lúc ${new Date(startedAt).toLocaleString('vi-VN')}, đã lưu ${rounds} vòng. Các vòng sau lần lưu cuối bị mất.`,
    resume: 'Tiếp tục',
    end: 'End và tính EXP',
  },
  /** Grouped reminder for viewers who answered without joining a team. */
  teamReminder: (names: string[], others: number) =>
    others > 0
      ? `${names.join(', ')} và ${others} bạn khác: comment 1–4 để vào đội nhé`
      : `${names.join(', ')}: comment 1–4 để vào đội nhé`,
  /** The `!diem` card: e.g. "Lan · Đội Miu Cam · 45 điểm · hạng 3". */
  scoreCard: (nickname: string, catName: string, points: number, rank: number) =>
    `${nickname} · Đội ${catName} · ${points} điểm · hạng ${rank}`,
  /** Written on each placeholder clip under the cat's name, per clip state (miu-studio). */
  placeholderClip: {
    idle: 'Nghỉ',
    dance: 'Nhảy',
    sad: 'Buồn',
    eat: 'Ăn',
    play: 'Chơi',
    groom: 'Chải lông',
    levelUp: 'Lên cấp',
    /** Third line on the clips of an outfit unlocked by levelling up: the level it unlocks at. */
    outfit: (unlockLevel: number) => `Đồ cấp ${unlockLevel}`,
  },
  /**
   * Thank-you toasts for gifts, rotated in order per kind. They name the cat,
   * the item and the giver, and never ask for gifts.
   */
  gift: {
    food: [
      (cat: string, item: string, nickname: string) => `${cat} được ăn ${item} của bạn ${nickname}`,
      (cat: string, item: string, nickname: string) => `${nickname} mời ${cat} một phần ${item}`,
      (cat: string, item: string, nickname: string) => `${cat} đang thưởng thức ${item} từ ${nickname}`,
    ],
    toy: [
      (cat: string, item: string, nickname: string) => `${cat} được chơi ${item} của bạn ${nickname}`,
      (cat: string, item: string, nickname: string) => `${nickname} mang ${item} tới cho ${cat}`,
      (cat: string, item: string, nickname: string) => `${cat} mê tít ${item} của bạn ${nickname}`,
    ],
    grooming: [
      (cat: string, item: string, nickname: string) => `${cat} được ${item} nhờ bạn ${nickname}`,
      (cat: string, item: string, nickname: string) => `${nickname} chiều ${cat} bằng ${item}`,
      (cat: string, item: string, nickname: string) => `${cat} lim dim nhờ ${item} của bạn ${nickname}`,
    ],
    roomEvent: [
      (item: string, nickname: string) => `${item}! Cả 4 mèo cảm ơn bạn ${nickname}`,
      (item: string, nickname: string) => `${nickname} mở ${item} cho cả phòng!`,
    ],
    /** For a viewer without a team; always followed by the join reminder. */
    noTeam: [
      (nickname: string) => `Cảm ơn bạn ${nickname}!`,
      (nickname: string) => `${nickname} ơi, cảm ơn bạn nhiều!`,
    ],
    withJoinReminder: (thanks: string) => `${thanks} Comment 1–4 để vào đội nhé`,
  },
  toast: {
    follow: (nickname: string) => `${nickname} vừa theo dõi kênh`,
    joined: (nickname: string, catName: string) => `${nickname} vào đội ${catName}`,
    switched: (nickname: string, catName: string) => `${nickname} chuyển sang đội ${catName}`,
    /** At session end, once per cat that levelled up; `newOutfit` when the level-up unlocks an outfit. */
    levelUp: (catName: string, level: number, newOutfit: boolean) =>
      newOutfit ? `${catName} lên cấp ${level}, mặc đồ mới!` : `${catName} lên cấp ${level}!`,
  },
} as const;
