# Miu Arena — Kiến trúc & Setup

Dec 3, 2026 · @Bằng Trần

## 1. Tổng quan

Miu Arena là game livestream TikTok chạy trên máy Mac cá nhân: 4 chú mèo AI đại diện 4 đội, người xem comment để vào đội và trả lời câu hỏi, tặng quà để đổi trang phục cho mèo, điểm tích lũy thành EXP để mèo lên cấp. Dự án chỉ phục vụ kênh của bạn, không bán, nên mọi thứ chạy local, chưa cần server.

**Mục tiêu bản đầu (MVP):**

- Đọc comment, quà, like, follow từ live theo thời gian thực.
- Chạy vòng quiz 4 đội, chấm điểm, cho mèo đội thắng nhảy.
- Quà đổi trang phục mèo, hiện tên người tặng.
- Bảng xếp hạng đội + người chơi, EXP và level lưu qua các buổi live.
- Overlay đẹp, đưa vào TikTok LIVE Studio (hoặc OBS) bằng Browser Source.

**Nguyên tắc tuân thủ TikTok (bắt buộc khi thiết kế):**

- Không lên hình, không nói: mọi thông tin (câu hỏi, đáp án, tên người tặng quà) hiện bằng chữ và hiệu ứng trên overlay. Không dùng giọng AI/TTS đọc thay.
- Bạn vẫn trông máy qua `miu-admin` suốt buổi live (xử lý lỗi, chặn spam, bấm End), không treo máy rồi bỏ đi. Live không người lên hình có rủi ro bị xếp chất lượng thấp, xem bảng rủi ro ở mục 8.
- Không xin quà kiểu lặp lại máy móc; không đổi quà lấy tiền, voucher hay hiện vật.
- Mèo tự tạo (không lấy clip người khác), nhạc có license, gắn nhãn "Mèo do AI tạo" trên overlay.
- Chỉ đọc dữ liệu live, không tự động gửi comment bằng session đăng nhập.
- Live trên acc phụ khi đủ điều kiện theo đúng điều kiện TikTok hiển thị cho acc đó (tùy khu vực: có nơi 50 follow + acc từ 30 ngày, có nơi 1.000 follow; 18+ để nhận quà), không gắn giỏ hàng lên acc này.

**Tên mã các phần:** `miu-bridge` (đọc live), `miu-core` (game engine), `miu-stage` (overlay), `miu-admin` (bảng điều khiển), `miu-studio` (công cụ tạo clip mèo).

## 2. Luật chơi

Mỗi phiên là một chuỗi vòng câu hỏi 30–45 giây; đội thắng vòng cho mèo nhảy, điểm cả phiên đổi thành EXP lúc kết thúc. Thuật ngữ tiếng Anh dùng trong code (Session, Round, Points, Round score…) định nghĩa trong `GLOSSARY.md`.

**Phiên (Session):** bắt đầu khi bạn bấm Start và chỉ kết thúc khi bạn bấm End trong admin. Mất kết nối bridge hay phải Go LIVE lại không kết thúc phiên. Xem mục 5 về cách xử lý khi live dừng hoặc máy crash.

**Lệnh comment:**

| Comment | Tác dụng | Ghi chú |
| --- | --- | --- |
| `1` `2` `3` `4` | Vào đội tương ứng | Được đổi đội tối đa 1 lần mỗi phiên |
| `A` `B` `C` `D` | Trả lời câu trắc nghiệm đang mở | Comment phải đúng một chữ A–D (hoa hay thường đều được); comment khác là chat thường. Chỉ tính lần trả lời đầu tiên mỗi câu |
| Chữ, với câu tự điền | Trả lời câu tự điền đang mở | Mỗi người đoán tối đa 3 lần, lần đúng đầu tiên được tính, đoán sai không bị trừ. Câu tự điền không được có đáp án là số, để không trùng lệnh vào đội |
| `!diem` | Overlay hiện vài giây: tên đội, điểm trong phiên hiện tại và hạng của người đó trong đội (vd "Lan · Đội Miu Cam · 45 điểm · hạng 3") | Giới hạn 1 lần/30 giây/người. Không hiện EXP cá nhân |
| `!thucdon` | Overlay hiện sổ thực đơn của mèo đội người đó | Giới hạn 1 lần/60 giây cho cả phòng |

**Vào đội:**

- Không giới hạn số người mỗi đội; overlay luôn hiện số thành viên từng đội để người mới tự chọn. Cân bằng đội đông/đội ít nhờ cách tính điểm bên dưới, không chặn người vào.
- Người đến sau vào đội được bất cứ lúc nào trừ lúc tổng kết (`summary`). Chỉ tính điểm từ câu trả lời sau khi vào đội, không bù điểm các vòng đã qua. Vào đội khi câu hỏi đang mở thì vẫn trả lời được câu đó.
- Điểm của một câu trả lời thuộc về đội của người đó **tại lúc trả lời**; đổi đội sau đó không chuyển điểm sang đội mới.

**Một vòng câu hỏi:**

1. Hiện câu hỏi + 4 lựa chọn A–D (hoặc câu tự điền), đếm ngược 20 giây. Câu hỏi hiện chữ lớn kèm âm báo bắt đầu.
2. Nhận đáp án từ comment của người đã có đội. Người chưa có đội mà trả lời thì câu đó không được tính (không cộng điểm, không tự xếp đội); overlay hiện một dòng chữ nhắc người đó comment `1`–`4` để vào đội. Chống ngập chữ: mỗi người được nhắc tối đa 1 lần mỗi phiên, và mỗi vòng overlay hiện tối đa 1 dòng nhắc gộp tên (vd "Lan, Minh và 12 bạn khác: comment 1–4 để vào đội nhé").
3. Hết giờ: khóa đáp án, hiện đáp án đúng, cộng điểm.
4. Mèo đội thắng vòng nhảy 5–8 giây; ba đội còn lại diễn trạng thái buồn hoặc idle. Nếu không ai trả lời đúng thì vòng đó không có đội thắng: bỏ bước ăn mừng, cả 4 mèo idle (không buồn), overlay vẫn hiện đáp án đúng.
5. Nghỉ 10–15 giây (overlay hiện tên người tặng quà và bảng xếp hạng), rồi sang câu tiếp.

**Tính điểm (chống đội đông thắng mãi):**

- Mỗi người trả lời đúng: 10 điểm cá nhân.
- Thưởng tốc độ: 3 người đúng nhanh nhất cả phòng được thêm 5/3/2. "Nhanh nhất" xếp theo thứ tự core nhận được comment, không theo timestamp của TikTok (để không phụ thuộc thư viện đọc live).
- Điểm đội của vòng = tổng điểm cá nhân đúng ÷ √(số thành viên đội đang hoạt động). Căn bậc hai giúp đội đông vẫn có lợi một chút nhưng không áp đảo.
- **Thành viên đang hoạt động** = thành viên của đội có chat thường hoặc gõ lệnh vào đội (`1`–`4`) trong 3 phút gần nhất (số phút đặt trong `config/game.json`); comment trả lời (chữ cái A–D, lượt đoán điền từ) không tính. Người trả lời đúng trong vòng luôn được tính là đang hoạt động cho đội mà họ trả lời. Mỗi người chỉ được tính cho tối đa một đội trong một vòng: ai đã trả lời đúng thì chỉ tính cho đội họ trả lời, kể cả khi đổi đội sau đó trong cùng vòng. Người đã rời live không kéo điểm đội xuống, và trả lời sai cũng không làm giảm điểm đội.
- Lội ngược dòng: mọi đội đang cùng thấp nhất theo điểm phiên **trước** vòng này được nhân 1,2 điểm vòng. Không áp dụng khi cả 4 đội bằng điểm (vd ở vòng đầu).
- Hòa vòng: đội có người trả lời đúng sớm nhất thắng.
- Đội thắng phiên = đội có tổng điểm phiên cao nhất lúc End. Hòa thì đội thắng nhiều vòng hơn thắng; vẫn hòa thì các đội đó cùng là đội thắng phiên.
- Phiên mà không đội nào ghi điểm (cả 4 đội 0 điểm) thì không có đội thắng phiên.

**Quà = vật phẩm chăm mèo (không cộng điểm):**

Mỗi món quà biến thành một vật phẩm cho mèo của đội người tặng. Quà chỉ đổi trạng thái và hình ảnh của mèo, không ảnh hưởng điểm trả lời, để game vẫn công bằng cho người không tặng.

| Nhóm | Ví dụ vật phẩm theo bậc quà (nhỏ → lớn) | Mèo làm gì | Tác dụng |
| --- | --- | --- | --- |
| Đồ ăn | Hạt khô → pate → cá hồi → mâm hải sản (tôm hùm, cua) | Clip ăn + bát/đĩa tương ứng hiện cạnh mèo | Tăng thanh No; món lớn làm mèo "phởn" và nhảy điệu đặc biệt |
| Đồ chơi | Cuộn len → cần câu lông → hộp carton → tháp cào móng | Clip chơi + đạo cụ | Tăng thanh Vui |
| Chăm sóc | Vuốt ve → chải lông → tắm bọt → spa | Clip lim dim, gừ gừ | Tăng thanh Sạch, mèo lấp lánh |
| Trang phục | Nơ → hoodie → áo Tết → vương miện | Đổi trang phục, tên người tặng dưới chân | Giữ đến khi bị món bậc cao hơn đè |
| Nhà của đội | Đệm → nhà gỗ → lâu đài mèo | Đồ trang trí lâu dài trong ô của đội | Lưu qua các buổi live, là "tài sản" của đội |
| Sự kiện cả phòng | Quà rất lớn: "Mưa cá", "Tiệc buffet", "Disco" | Cả 4 mèo cùng ăn hoặc nhảy, hiệu ứng toàn màn hình | Người tặng được ghi lên bảng "Đại gia của mèo" |

**Thanh nhu cầu (kiểu nuôi thú ảo):**

- Mỗi mèo có 3 thanh: No, Vui, Sạch (0–100), tự giảm khoảng 1 điểm mỗi 30 giây khi đang live.
- Thanh thấp: mèo dùng clip ủ rũ ở trạng thái chờ. Cả 3 thanh trên 80: mèo vào trạng thái "Hạnh phúc", idle vui vẻ hơn và có hào quang.
- Like cũng góp: mỗi 100 like của đội = 1 lần vuốt ve (+2 Vui), để người không tặng vẫn chăm được mèo.
- Thanh nhu cầu không đổi điểm quiz; chúng chỉ quyết định mèo trông thế nào.

**Danh hiệu và sưu tập:**

- "Sen chính" của mỗi mèo = người chăm nhiều nhất trong tuần, hiện cạnh mèo.
- "Sổ thực đơn": món ăn lần đầu được tặng mở khóa thẻ trong bộ sưu tập của mèo; xem bằng comment `!thucdon`.

**Giữ số clip trong tầm tay:** chỉ làm vài clip hành động chung (ăn, chơi, lim dim, hạnh phúc). Món cụ thể (hạt, tôm hùm, cuộn len…) là ảnh đạo cụ PNG vẽ chồng lên bằng PixiJS cạnh mèo. Thêm món mới = thêm một ảnh + một dòng trong `config/items.json`, không phải tạo lại video.

**Hàng đợi:** quà gửi liên tiếp (streak) gộp thành một lần xử lý khi streak kết thúc; mỗi mèo tối đa một hành động cùng lúc, hành động sau chờ hành động trước xong (tối thiểu 3 giây); sự kiện cả phòng được ưu tiên.

Khi có quà, overlay hiện một dòng chữ theo mẫu như đang chăm mèo thật ("Miu Cam được ăn tôm hùm của bạn X"), có nhiều mẫu câu xoay vòng; không hiện câu xin quà lặp lại máy móc.

**EXP và cấp độ (lưu vĩnh viễn):**

- Kết thúc phiên: EXP của mỗi mèo += tổng điểm đội trong phiên; đội thắng phiên thêm 20% (khi hòa, mọi đội thắng phiên đều được thêm 20%).
- Ngưỡng lên cấp n = 500 × n^1,5 EXP (cấp 2 ≈ 1.414, cấp 5 ≈ 5.590).
- Mỗi cấp mở thêm một thứ: điệu nhảy mới, phụ kiện, khung tên, hiệu ứng ăn mừng.
- Người chơi cũng có EXP cá nhân để xếp hạng tuần: kết thúc phiên, EXP của mỗi người += tổng điểm cá nhân họ kiếm được trong phiên. Quà và like không cộng vào EXP cá nhân.
- Bảng tuần reset vào thứ Hai 00:00 giờ Việt Nam (UTC+7), không theo giờ máy. Phiên kéo dài qua mốc này thì toàn bộ điểm của phiên tính cho tuần mà phiên bắt đầu.

**Ngân hàng câu hỏi:** AI sinh sẵn theo chủ đề (kiến thức chung, động vật, Việt Nam, đố vui), bạn duyệt rồi nạp vào DB. Không gọi AI trong lúc live.

**Chọn câu tiếp theo:** chọn ngẫu nhiên trong các câu đã duyệt và chưa dùng trong 7 ngày qua; không lặp chủ đề hai vòng liên tiếp nếu còn chủ đề khác. Nếu hết câu thì lấy câu lâu chưa dùng nhất và admin hiện cảnh báo. Bản đầu chưa xét độ khó.

## 3. Kiến trúc tổng thể

Tất cả chạy trên Mac: dữ liệu đi một vòng từ TikTok LIVE vào miu-bridge, qua miu-core, ra overlay, rồi LIVE Studio phát ngược lên TikTok.

&#91;embedded content: Kiến trúc Miu Arena · 8 thành phần, 1 vòng lặp live\]

Ba quyết định thiết kế chính:

- **Bridge là adapter tách rời.** Thư viện đọc live không chính thức nên có lúc hỏng; đổi adapter (thật, mock, hoặc bản Python) không đụng tới game.
- **Core là nguồn sự thật duy nhất.** Overlay chỉ nhận lệnh và vẽ; tắt mở lại overlay giữa live sẽ nhận `state.snapshot` và hiện đúng ngay.
- **AI chỉ dùng offline.** Câu hỏi và clip mèo được tạo, duyệt trước bằng miu-studio; trong lúc live không gọi API AI nào, nên không có độ trễ hay chi phí phát sinh.

## 4. Tech stack và cấu trúc thư mục

Toàn bộ dùng TypeScript trong một monorepo pnpm, chạy bằng một lệnh `pnpm dev` trên Mac.

| Phần | Công nghệ | Vì sao chọn |
| --- | --- | --- |
| Runtime | Node.js 22 LTS + TypeScript, `tsx` để chạy dev | Một ngôn ngữ cho cả backend và overlay |
| Đọc live (`miu-bridge`) | `tiktok-live-connector` (npm) | Thư viện phổ biến nhất, có sự kiện chat, gift, like, follow, member |
| Game engine (`miu-core`) | Fastify + `ws` (WebSocket), `xstate` cho state machine, `zod` để kiểm dữ liệu | Logic rõ ràng, dễ test |
| Lưu trữ | SQLite qua `better-sqlite3` + `drizzle-orm` | Một file `.db`, không cần cài server |
| Overlay (`miu-stage`) | Vite + React + PixiJS (WebGL) để phát video mèo, `zustand` cho state | Mượt 60 fps, nền trong suốt |
| Admin (`miu-admin`) | Vite + React + Tailwind | Điều khiển game, giả lập người xem (vào đội, trả lời), comment và quà, xem log |
| Clip mèo | WebM VP9 có kênh alpha (nền trong suốt), `ffmpeg` để chuyển đổi | Ghép 4 mèo lên một sân khấu |
| Kiểm thử | Vitest | Test luật chấm điểm, EXP |
| Phát live | TikTok LIVE Studio (macOS) hoặc OBS + stream key | Nhận overlay qua Browser Source |

**Cây thư mục:**

```
miu-arena/
├─ apps/
│  ├─ core/            # miu-core: Fastify + WebSocket + game engine
│  │  ├─ src/
│  │  │  ├─ bridge/    # miu-bridge: kết nối TikTok, chuẩn hóa sự kiện
│  │  │  │  ├─ tiktok.ts      # adapter thật
│  │  │  │  └─ mock.ts        # adapter giả lập (admin bấm nút)
│  │  │  ├─ game/
│  │  │  │  ├─ machine.ts     # state machine vòng chơi
│  │  │  │  ├─ scoring.ts     # chấm đáp án, tính điểm
│  │  │  │  ├─ teams.ts       # vào đội, đổi đội
│  │  │  │  ├─ gifts.ts       # quà → vật phẩm, hàng đợi hành động
│  │  │  │  ├─ care.ts        # thanh No/Vui/Sạch, nhà đội, sổ thực đơn
│  │  │  │  └─ progression.ts # EXP, level
│  │  │  ├─ db/        # schema drizzle + migrations
│  │  │  ├─ ws/        # phát sự kiện tới overlay/admin
│  │  │  └─ server.ts
│  │  └─ test/
│  ├─ stage/           # miu-stage: overlay 1080×1920
│  └─ admin/           # miu-admin: bảng điều khiển
├─ packages/
│  └─ shared/          # kiểu dữ liệu, tên sự kiện dùng chung
├─ assets/
│  ├─ cats/            # thư viện clip (xem mục 6)
│  ├─ items/           # ảnh đạo cụ PNG (bát, tôm hùm, cuộn len…)
│  ├─ sfx/             # hiệu ứng âm thanh có license
│  └─ questions/       # câu hỏi đã duyệt (.json)
├─ tools/
│  └─ studio/          # miu-studio: script ffmpeg, kiểm tra clip, sinh câu hỏi
├─ config/
│  ├─ game.json        # thời gian vòng, điểm, ngưỡng level
│  ├─ gifts.json       # quà TikTok → vật phẩm
│  ├─ items.json       # vật phẩm: nhóm, bậc, tác dụng, ảnh đạo cụ
│  └─ cats.json        # manifest mèo/trang phục/trạng thái
├─ data/miu.db         # SQLite (không commit)
├─ .env                # TIKTOK_USERNAME, SIGN_API_KEY (không commit)
└─ pnpm-workspace.yaml
```

Cổng mặc định: core `localhost:4000` (HTTP + WS), stage `localhost:5173`, admin `localhost:5174`. Bản build của stage được core phục vụ tại `localhost:4000/stage` để LIVE Studio trỏ vào một địa chỉ cố định.

## 5. Dữ liệu, sự kiện và state machine

Core là nguồn sự thật duy nhất: mọi sự kiện TikTok được chuẩn hóa thành `LiveEvent`, đi qua game engine, rồi core phát `StageEvent` cho overlay. Overlay không tự tính toán gì.

**Bảng SQLite:**

| Bảng | Cột chính | Ghi chú |
| --- | --- | --- |
| `players` | `user_id` (PK, id TikTok), `nickname`, `avatar_url`, `xp_total`, `xp_week`, `xp_week_key`, `first_seen`, `last_seen` | Định danh theo `user_id`, không theo nickname (nickname đổi được). `xp_week_key` là ngày thứ Hai của tuần mà `xp_week` thuộc về |
| `cats` | `id` (1–4), `name`, `level`, `xp`, `outfit_id`, `outfit_by_user`, `full`, `fun`, `clean` | Trạng thái lâu dài của 4 mèo, kể cả 3 thanh nhu cầu |
| `sessions` | `id`, `started_at`, `ended_at` | Mỗi lần live = 1 phiên; `ended_at` trống nghĩa là phiên chưa End (core hỏi Tiếp tục hay End khi khởi động lại) |
| `session_winners` | `session_id`, `cat_id` | Đội thắng phiên; nhiều dòng khi hòa |
| `memberships` | `session_id`, `user_id`, `cat_id`, `switches`, `joined_at` | Đội của người chơi trong phiên |
| `questions` | `id`, `topic`, `kind`, `prompt`, `choices` (JSON), `answer`, `aliases` (JSON), `difficulty`, `approved`, `times_used`, `last_used_at` | Chỉ lấy câu `approved = 1`; `last_used_at` dùng cho luật không lặp câu trong 7 ngày |
| `rounds` | `id`, `session_id`, `number`, `question_id`, `opened_at`, `closed_at`, `winner_cat_id`, `team_scores` (JSON), `discarded` | `discarded` = vòng bị bỏ vì bấm End giữa vòng hoặc mất do crash sau checkpoint cuối |
| `answers` | `round_id`, `user_id`, `cat_id`, `text`, `correct`, `points`, `latency_ms` | Dùng để xem lại và cân chỉnh luật |
| `gifts` | `id`, `session_id`, `user_id`, `gift_name`, `gift_id`, `repeat_count`, `diamonds`, `cat_id`, `item_id`, `created_at` | Ghi cả quà không có vật phẩm; dùng để tính "Sen chính" và "Đại gia của mèo" |
| `home_items` | `cat_id`, `item_id`, `by_user_id`, `created_at` | Đồ trang trí nhà của đội, lưu lâu dài |
| `menu_unlocks` | `cat_id`, `item_id`, `first_user_id`, `unlocked_at` | Sổ thực đơn: món đã mở khóa |
| `event_log` | `id`, `ts`, `type`, `payload` (JSON) | Nhật ký thô để debug, xóa sau 7 ngày |

**Sự kiện vào (bridge → core), đã chuẩn hóa:**

```ts
type LiveEvent =
  | { type: 'chat';   userId: string; nickname: string; avatar: string; text: string; ts: number }
  | { type: 'gift';   userId: string; nickname: string; giftId: number; giftName: string;
      diamonds: number; repeatCount: number; streakEnded: boolean; ts: number }
  | { type: 'like';   userId: string; count: number; ts: number }
  | { type: 'follow'; userId: string; nickname: string; ts: number }
  | { type: 'roomJoin'; userId: string; nickname: string; ts: number }
  | { type: 'viewers'; count: number; ts: number }
  | { type: 'connection'; status: 'connected' | 'disconnected' | 'error'; detail?: string }
  | { type: 'streamEnd'; ts: number };   // live đã dừng: chỉ cảnh báo, không kết thúc phiên
```

**Sự kiện ra (core → stage/admin qua WebSocket):**

| Sự kiện | Dữ liệu | Overlay làm gì |
| --- | --- | --- |
| `state.snapshot` | Toàn bộ trạng thái | Vẽ lại từ đầu (khi overlay vừa mở hoặc kết nối lại) |
| `session.state` | `state`, `roundNumber`, `autoAdvance`, `paused` | Biết phiên đang ở bước nào |
| `team.joined` | `userId`, `nickname`, `catId`, `switched` | Hiện avatar bay vào đội |
| `round.opened` | `roundId`, `number`, `prompt`, `choices` (trống với câu tự điền), `guessLimit`, `endsAt` | Hiện câu hỏi + đồng hồ; phát lại với `endsAt` mới sau khi resume |
| `round.tick` | `answeredByTeam` | Thanh tiến độ mỗi đội |
| `round.closed` | `answer`, `teamScores`, `comebackCatIds`, `winnerCatId`, `topPlayers` | Hiện đáp án, bảng điểm vòng |
| `team.reminder` | `nicknames`, `others` | Dòng nhắc gộp cho người chưa có đội (tối đa 1 dòng mỗi vòng) |
| `player.score` | `nickname`, `catId`, `points`, `rank` | Thẻ `!diem` |
| `session.result` | `teams`, `winnerCatIds`, `players`, `rounds` | Màn tổng kết khi bấm End |
| `admin.warning` | `kind`, `text` | Chỉ admin: live đã dừng, hết câu hỏi chưa dùng trong 7 ngày |
| `session.unfinished` | `sessionId`, `startedAt`, `rounds` | Chỉ admin: hỏi Tiếp tục hay End phiên chưa End |
| `cat.play` | `catId`, `state` (idle, happy, dance, sad, levelup), `outfitId` | Phát clip tương ứng |
| `cat.action` | `catId`, `action` (eat, play, groom), `itemId`, `byNickname` | Phát clip chăm + ảnh đạo cụ + dòng chữ người tặng |
| `cat.needs` | `catId`, `full`, `fun`, `clean`, `happy` | Cập nhật 3 thanh nhu cầu, hào quang |
| `team.home` | `catId`, `items` | Vẽ lại đồ trang trí trong ô của đội |
| `room.event` | `kind` (vd fish-rain, buffet, disco), `byNickname` | Hiệu ứng toàn màn hình, cả 4 mèo cùng diễn |
| `cat.outfit` | `catId`, `outfitId`, `byNickname` | Đổi trang phục + tên người tặng |
| `cat.levelup` | `catId`, `level`, `unlocked` | Hiệu ứng lên cấp |
| `leaderboard` | `teams`, `players` (top 5) | Cập nhật bảng |
| `toast` | `kind`, `text` | Thông báo ngắn (follow, quà lớn) |

Mỗi sự kiện có `seq` tăng dần; overlay thấy lệch `seq` thì xin `state.snapshot` mới.

**State machine của phiên (`xstate`):**

```
idle ──start──▶ lobby ──nextRound──▶ answering ──timeout──▶ reveal ──▶ celebrate ──▶ intermission
                 ▲                                                                 │
                 └──────────────────── auto / nextRound ───────────────────────┘
(mọi trạng thái) ──pause──▶ paused ──resume──▶ trạng thái cũ
(mọi trạng thái) ──end──▶ summary (tính EXP, lưu DB) ──▶ idle
```

- `lobby`: chỉ nhận vào đội, mèo idle; bạn chào người xem.
- `answering`: nhận đáp án 20 giây (tên trạng thái không dùng `question` để khỏi trùng với "câu hỏi" trong ngân hàng). `reveal`: 4 giây. `celebrate`: độ dài clip dance (5–8 giây), bỏ qua khi vòng không có đội thắng. `intermission`: 10–15 giây.
- Quà và vào đội được xử lý ở mọi trạng thái trừ `summary`.
- Chế độ tự động sang vòng mới bật mặc định (bạn chỉ trông máy qua admin); có thể tắt để bấm tay.
- `paused` giữa lúc nhận đáp án: đồng hồ dừng, comment đến trong lúc dừng không tính là câu trả lời; `resume` chạy tiếp thời gian còn lại. Vào đội vẫn hoạt động khi dừng.
- Bấm End khi vòng đang dở: bỏ vòng đó, không tính điểm, rồi mới sang `summary`.

**Kết thúc phiên và an toàn dữ liệu:**

- Phiên chỉ kết thúc khi bạn bấm End; không tự kết thúc theo thời gian.
- Khi thư viện đọc live báo live đã dừng mà phiên chưa End, admin hiện cảnh báo lớn "Live đã dừng, bấm End để lưu EXP".
- Điểm được lưu xuống DB sau mỗi 3 vòng (số vòng đặt trong `config/game.json`). Nếu crash, mất tối đa phần điểm của các vòng chưa lưu.
- Core khởi động lại mà còn phiên chưa End: admin hỏi **Tiếp tục** hay **End và tính EXP**.

**Chấm đáp án:** chuẩn hóa bỏ dấu, chữ thường, bỏ khoảng trắng và emoji; khớp với `answer` hoặc `aliases`; câu trả lời chữ cho phép sai 1 ký tự khi đáp án dài từ 6 ký tự (khoảng cách Levenshtein ≤ 1; số ký tự đặt ở `round.fillInTypoMinLength` trong `config/game.json`).

## 6. Pipeline tạo mèo bằng AI

Mèo là thư viện clip tạo sẵn, không tạo trong lúc live. Bản đầu cần 56 clip:

- 36 clip trạng thái: 4 mèo × 3 trang phục × 3 trạng thái (idle, dance, sad).
- 4 clip lên cấp.
- 16 clip chăm mèo: 4 mèo × (ăn, chơi, lim dim, hạnh phúc), chỉ làm với trang phục mặc định. Khi diễn clip chăm, trang phục tạm ẩn rồi hiện lại khi về idle. Bản sau có thể làm clip chăm cho cả 3 trang phục (thêm 32 clip).

**Quy trình cho mỗi con mèo:**

1. **Thiết kế nhân vật (ảnh):** tạo 10–20 bản bằng model ảnh (Midjourney, Flux, Kling, Seedance…), chọn 1. Mỗi mèo khác hẳn nhau về màu lông và dáng để người xem phân biệt ngay (vd cam, xám, đen trắng, tam thể).
2. **Character sheet:** từ ảnh đã chọn, tạo góc chính diện, 3/4, nghiêng. Lưu vào `assets/cats/<mèo>/ref/`. Từ đây mọi clip đều dùng ảnh tham chiếu này.
3. **Ảnh tư thế gốc (neutral pose):** mèo ngồi thẳng, nhìn camera, khung hình và ánh sáng cố định. Làm một ảnh gốc cho mỗi trang phục (chỉnh ảnh để mặc đồ, giữ nguyên tư thế).
4. **Tạo video (image-to-video):** frame đầu = frame cuối = ảnh tư thế gốc. Prompt chỉ mô tả chuyển động ("mèo nhún theo nhịp, giơ hai chân trước vẫy, quay lại tư thế ban đầu"). Camera cố định, không zoom.
5. **Chọn lọc:** tạo 3–5 bản mỗi clip, giữ 1. Loại bản bị biến dạng (chân thừa, mặt đổi), lệch màu, hoặc frame cuối không khớp frame đầu.
6. **Hậu kỳ bằng `miu-studio`:** cắt, chuẩn hóa kích thước và fps, kiểm tra loop, xuất WebM.
7. **Nạp vào manifest** (`config/cats.json`) và xem thử trong admin.

**Hai cách xử lý nền:**

- **MVP: mỗi mèo một ô riêng, giữ nền.** Tạo clip với cùng một phông (vd góc phòng màu riêng của đội). Overlay xếp 4 ô thành lưới 2×2 hoặc hàng ngang. Không cần tách nền, ít lỗi nhất.
- **Nâng cao: nền trong suốt.** Tạo trên nền trơn một màu rồi tách nền bằng model matting (vd RobustVideoMatting, BiRefNet). Lông mèo dễ bị viền xấu, cần thử kỹ; xuất WebM VP9 có alpha.

**Chuẩn clip:**

| Thuộc tính | Giá trị |
| --- | --- |
| Kích thước | 720×720 (ô vuông) |
| FPS | 30 |
| Độ dài | idle và happy 4–6 giây (loop), dance 6–8 giây, sad 3–4 giây, eat/play/groom 4–6 giây, levelup khoảng 4 giây |
| Định dạng | WebM VP9 (alpha nếu dùng nền trong suốt), không âm thanh |
| Dung lượng | Mục tiêu dưới 3 MB/clip |
| Tên file | `assets/cats/<catId>/<outfitId>/<state>.webm` |

Lệnh chuyển đổi mẫu (ô có nền):

```bash
ffmpeg -i raw/dance.mp4 -vf "crop=ih:ih,scale=720:720,fps=30" \
  -c:v libvpx-vp9 -b:v 0 -crf 32 -an assets/cats/1/default/dance.webm
```

**Manifest (`config/cats.json`):**

```json
{
  "cats": [
    { "id": 1, "name": "Miu Cam", "color": "#F59E0B",
      "outfits": [
        { "id": "default", "tier": 0 },
        { "id": "ao-hoodie", "tier": 1 },
        { "id": "vuong-mien", "tier": 3 }
      ],
      "states": ["idle", "dance", "sad"],
      "care": ["eat", "play", "groom", "happy"],
      "levelup": "assets/cats/1/levelup.webm"
    }
  ]
}
```

**Kiểm tra tự động trong `miu-studio`:** đủ file theo manifest, đúng kích thước và fps, frame đầu/cuối gần giống nhau (so sánh SSIM bằng ffmpeg), dung lượng dưới ngưỡng.

**Trước khi dùng thật:** đọc điều khoản của model bạn chọn xem gói đang dùng có cho phép sử dụng thương mại (live có nhận quà) không; gắn nhãn "Mèo do AI tạo" trên overlay.

**Trong lúc chờ clip thật:** dùng clip placeholder (hình mèo tròn màu + chữ trạng thái) do `miu-studio` sinh bằng ffmpeg, để phát triển game không bị chặn.

## 7. Setup máy Mac từng bước

Máy cần Apple Silicon (M1 trở lên) để chạy TikTok LIVE Studio bản Mac; RAM 16 GB trở lên là thoải mái khi vừa live vừa chạy overlay.

**Bước 1 — Công cụ dòng lệnh:**

```bash
xcode-select --install
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
brew install git ffmpeg fnm
fnm install 22 && fnm default 22
corepack enable && corepack prepare pnpm@latest --activate
node -v && pnpm -v && ffmpeg -version | head -1   # kiểm tra
```

**Bước 2 — Ứng dụng:**

- [ ] VS Code (kèm extension ESLint, Prettier)
- [ ] TikTok LIVE Studio bản macOS Apple Silicon, tải từ trang chính thức `tiktok.com/studio/download`
- [ ] OBS Studio (dự phòng nếu LIVE Studio lỗi): `brew install --cask obs`
- [ ] DB Browser for SQLite để xem dữ liệu: `brew install --cask db-browser-for-sqlite`
- [ ] Google Chrome để mở overlay/admin khi dev (Chromium hỗ trợ WebM có alpha)
- [ ] Tài khoản công cụ tạo ảnh và video AI (gói thấp nhất hoặc dùng thử)

**Bước 3 — Tạo project và biến môi trường:**

```bash
mkdir miu-arena && cd miu-arena && git init
# tạo cấu trúc như mục 4, rồi:
pnpm install
cp .env.example .env
```

```bash
# .env
TIKTOK_USERNAME=ten_acc_phu        # không có @
SIGN_API_KEY=                      # nếu thư viện đọc live yêu cầu
BRIDGE_MODE=mock                   # mock | tiktok
CORE_PORT=4000
DB_PATH=./data/miu.db
```

**Bước 4 — Chạy thử không cần live:**

1. `pnpm dev` → core, stage, admin cùng chạy.
2. Mở `localhost:5174` (admin), bấm "+20 viewers" (người xem giả vào đội ngẫu nhiên), thử "Comment" và "Gift".
3. Chạy thử một phiên: bấm Start, rồi Next round; tick "Answer every round" để người xem giả tự trả lời mỗi vòng (khoảng 60% đúng), hoặc bấm "Viewers answer" từng vòng. Các vòng tự chuyển tiếp; bấm End để tính và lưu EXP.
4. Mở `localhost:5173` (stage) ở cửa sổ 9:16 để xem overlay phản ứng.
5. Khi ổn, đổi `BRIDGE_MODE=tiktok` và đặt `TIKTOK_USERNAME` là một kênh đang live bất kỳ để thử với dữ liệu thật (chỉ đọc).

**Bước 5 — Cấu hình TikTok LIVE Studio:**

1. Đăng nhập acc phụ (đã đủ điều kiện live).
2. Chọn khung dọc 9:16, độ phân giải 1080×1920.
3. Thêm nguồn Link/Browser: `http://localhost:4000/stage`, kích thước 1080×1920, đặt làm lớp nền.
4. Không thêm camera và micro. Âm thanh chỉ gồm nhạc nền và SFX phát từ overlay (bật âm thanh của nguồn Browser).
5. Tránh đặt chữ quan trọng ở khoảng 25% dưới cùng và cạnh phải: đó là nơi giao diện TikTok (comment, nút quà) che mất.
6. Phát thử với chế độ xem trước rồi mới Go LIVE.

Dự phòng OBS: canvas 1080×1920, Browser Source cùng địa chỉ, dán Server URL + Stream Key mới lấy từ TikTok vào Settings → Stream → Custom (key đổi mỗi lần live).

**Bước 6 — Thiết lập máy khi live:**

- Giữ máy thức: `caffeinate -dimsu` trong một cửa sổ Terminal riêng, cắm sạc.
- Bật Không làm phiền, tắt thông báo và ứng dụng không cần thiết.
- Mạng: ưu tiên dây LAN; tốc độ upload ổn định từ 10 Mbps.

## 8. Chi phí, lộ trình, checklist và rủi ro

Tổng chi phí bản đầu khoảng 0,5–3 triệu đồng (ước tính), phần lớn là credit AI tạo mèo; phần mềm đều miễn phí.

| Khoản | Ước tính | Ghi chú |
| --- | --- | --- |
| LIVE Studio, OBS, Node, SQLite, ffmpeg | 0đ | Mã nguồn mở hoặc miễn phí |
| Credit AI ảnh + video (khoảng 56 clip, tạo lại 3–5 lần) | 0,5–2 triệu, 1–2 tháng | Kiểm tra giá credit thực tế trên trang nhà cung cấp |
| AI sinh ngân hàng câu hỏi | Dưới 100 nghìn | Sinh một lần vài trăm câu, duyệt tay |
| Nhạc nền, SFX có license | 0–500 nghìn/tháng | Nguồn miễn phí cho thương mại hoặc thư viện trả phí |
| Sign API key cho thư viện đọc live | 0đ khi test, có thể trả phí khi dùng nhiều | Chỉ cần nếu thư viện yêu cầu |
| Server/VPS | 0đ | Chưa cần, mọi thứ chạy trên Mac |

**Lộ trình (khoảng 8–10 tuần, làm buổi tối):**

1. **Tuần 1 — Nền móng:** monorepo, core + WS, bridge mock, admin gửi sự kiện giả. Xong khi: bấm nút admin thấy log trên stage.
2. **Tuần 2 — Game loop:** state machine, vào đội, quiz, chấm điểm, SQLite, test Vitest cho điểm. Xong khi: chạy trọn 10 vòng bằng mock.
3. **Tuần 3 — Overlay:** 4 ô mèo placeholder, câu hỏi, đồng hồ, bảng xếp hạng, toast. Xong khi: nhìn ổn ở khung 9:16.
4. **Tuần 4 — Quà + EXP:** quà → vật phẩm, trang phục theo bậc, hàng đợi, lên cấp. Nối bridge thật vào live người khác để thử tải.
5. **Tuần 5–6 — Chăm mèo:** thanh No/Vui/Sạch, clip chăm + ảnh đạo cụ, like thành vuốt ve, nhà của đội, sổ thực đơn, sự kiện cả phòng, "Sen chính" và "Đại gia của mèo". Xong khi: chạy trọn một phiên mock có quà mọi nhóm.
6. **Song song tuần 1–8 — Mèo AI + nuôi acc phụ:** thiết kế 4 mèo, làm 56 clip và ảnh đạo cụ; đăng video ngắn mèo nhảy để kéo follow.
7. **Khi acc phụ đủ điều kiện — Live thử:** 3–5 buổi, mỗi buổi 60–90 phút; xem lại bảng `answers`, `gifts` để chỉnh điểm và thời gian vòng.

**Checklist trước mỗi buổi live:**

- [ ] `pnpm start` chạy, admin báo bridge "connected" sau khi bấm Go LIVE
- [ ] Overlay hiện đúng trong LIVE Studio, nghe được nhạc nền và SFX
- [ ] Ngân hàng còn ít nhất 60 câu chưa dùng trong 7 ngày qua
- [ ] `caffeinate` đang chạy, Không làm phiền đang bật, cắm sạc
- [ ] Nhãn "Mèo do AI tạo" hiển thị
- [ ] Bạn trông máy qua admin đến hết buổi; kết thúc bằng nút End để lưu EXP

**Rủi ro và cách xử lý:**

| Rủi ro | Ảnh hưởng | Cách xử lý |
| --- | --- | --- |
| Thư viện đọc live hỏng khi TikTok đổi | Game không nhận comment/quà | Bridge là adapter riêng; cập nhật bản mới hoặc đổi sang bản Python; admin hiện cảnh báo khi mất kết nối; tạm chơi bằng tay |
| Live không người lên hình, không giọng nói bị xếp là nội dung tĩnh hoặc không người trông | Mất tính năng LIVE, giảm đề xuất | Rủi ro cao nhất của dự án. Màn hình luôn thay đổi theo comment và quà; câu hỏi không lặp trong 7 ngày; bạn trông máy qua admin; không xin quà máy móc, không phần thưởng bằng tiền |
| Clip AI không đồng nhất giữa các lần tạo | Mèo trông khác nhau, chuyển clip giật | Character sheet + ảnh tư thế gốc; tạo dư và lọc; kiểm tra SSIM |
| Nhạc hoặc hình vi phạm bản quyền | Live bị tắt tiếng hoặc ngắt | Chỉ dùng asset tự tạo và nhạc có license |
| Spam comment, từ ngữ xấu trên overlay | Hình ảnh kênh | Lọc từ cấm trước khi hiện nickname/nội dung; giới hạn tần suất mỗi người |
| Mac nóng hoặc giật khi live lâu | Rớt khung hình | Clip 720px, overlay giới hạn 60 fps, tắt ứng dụng khác, kê máy thoáng |

**Nguồn tham khảo (đọc ngày 02–03/12/2026):**

- [Quy tắc TikTok LIVE cấm tương tác bằng giọng AI/ghi âm](https://www.socialmediatoday.com/news/tiktok-bans-ai-generated-voices-in-shopping-livestreams/822977/)
- [Nội dung LIVE tĩnh, không người trông, lặp lại bị xem là chất lượng thấp](https://streamer.guide/guides/tiktok-live-rules)
- [TikTok LIVE Studio có bản macOS](https://blog.tikfinity.com/?p=15106)
- [tiktok-live-connector trên npm](https://npmjs.com/package/tiktok-live-connector)
- [Stream key TikTok đổi mỗi lần live khi dùng OBS](https://obs-versions.com/blog/obs-tiktok-live-streaming-guide)
