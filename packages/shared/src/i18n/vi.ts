/**
 * Viewer-facing Vietnamese strings. Code references keys only; never put
 * Vietnamese text directly in logic.
 */
export const vi = {
  aiLabel: 'Mèo do AI tạo',
  joinHint: 'Comment 1, 2, 3 hoặc 4 để vào đội',
  members: (n: number) => `${n} thành viên`,
  viewers: (n: number) => `${n} người xem`,
  toast: {
    follow: (nickname: string) => `${nickname} vừa theo dõi kênh`,
    joined: (nickname: string, catName: string) => `${nickname} vào đội ${catName}`,
    switched: (nickname: string, catName: string) => `${nickname} chuyển sang đội ${catName}`,
  },
} as const;
