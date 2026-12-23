window.guacamoleSimulation = {
  columns: [
    { title: "브라우저", nodes: [
      { id: "keyboard", title: "Guacamole.Keyboard", detail: "키 입력 콜백" },
      { id: "client", title: "Guacamole.Client", detail: "입력 명령과 화면 핸들러" },
      { id: "tunnel", title: "WebSocketTunnel", detail: "명령 직렬화와 파싱" },
      { id: "display", title: "Guacamole.Display", detail: "레이어와 프레임 작업 큐" }
    ] },
    { title: "Java 웹앱", nodes: [
      { id: "endpoint", title: "WebSocketTunnelEndpoint", detail: "onMessage() · sendText()" },
      { id: "writer", title: "GuacamoleWriter", detail: "필터 · writeInstruction()" },
      { id: "reader", title: "GuacamoleReader", detail: "read() · 명령 묶음" }
    ] },
    { title: "guacd 부모", nodes: [
      { id: "upstream", title: "연결 쓰기 스레드", detail: "TCP에서 읽어 Unix FD에 쓰기" },
      { id: "downstream", title: "연결 I/O 스레드", detail: "Unix FD에서 읽어 TCP에 쓰기" }
    ] },
    { title: "guacd 자식", nodes: [
      { id: "user", title: "guac_user", detail: "명령 파서 · 사용자 입력 핸들러" },
      { id: "rdp", title: "RDP 플러그인", detail: "입력 FIFO · FreeRDP" },
      { id: "render", title: "guac_display", detail: "변경 영역 · 렌더 스레드" },
      { id: "broadcast", title: "client->socket", detail: "사용자 소켓에 화면 방송" }
    ] },
    { title: "원격 호스트", nodes: [
      { id: "server", title: "RDP 서버", detail: "원격 입력과 그래픽 갱신" }
    ] }
  ],
  scenarios: [
    { title: "키 입력 전달", steps: [
      {
        title: "키 눌림을 받는다",
        path: ["keyboard", "client"],
        signal: "sendKeyEvent(1, 97)",
        transport: "브라우저 입력 콜백",
        detail: "Guacamole.Keyboard가 키를 keysym으로 전달합니다. 화면의 guacClient 지시문은 눌림을 뜻하는 1과 keysym 97을 Client에 넘깁니다.",
        source: "#input-flow"
      },
      {
        title: "Guacamole 명령을 만든다",
        path: ["client", "tunnel"],
        signal: "sendMessage(\"key\", 97, 1)",
        transport: "브라우저 객체 호출",
        detail: "Client가 입력을 받을 상태인지 확인한 다음 키 코드와 눌림 값을 터널에 보냅니다. WebSocketTunnel은 OPEN 또는 UNSTABLE 상태에서 명령을 문자열로 만듭니다.",
        source: "#input-flow"
      },
      {
        title: "WebSocket 메시지를 보낸다",
        path: ["tunnel", "endpoint"],
        signal: "3.key,2.97,1.1;",
        transport: "WS/WSS 텍스트 메시지",
        detail: "Parser.toInstruction()이 각 요소에 길이 접두사를 붙입니다. WebSocket.send()로 보낸 메시지는 Tomcat의 MessageHandler.Whole<String>에 문자열 하나로 도착합니다.",
        source: "#wire-boundaries"
      },
      {
        title: "명령을 검증하고 TCP에 쓴다",
        path: ["endpoint", "writer", "upstream"],
        signal: "tunnel.acquireWriter() → writeInstruction() → flush()",
        transport: "JVM → Guacamole TCP",
        detail: "onMessage()가 쓰기 잠금을 얻고 FilteredGuacamoleWriter에서 opcode를 확인합니다. key는 일반 명령이므로 WriterGuacamoleWriter가 guacd TCP 소켓에 쓰고 flush합니다. 이후 엔드포인트가 쓰기 잠금을 풉니다.",
        source: "#input-flow"
      },
      {
        title: "사용자별 자식 스레드에 전달한다",
        path: ["upstream", "user"],
        signal: "guac_socket_read() → __write_all() → guac_parser_read()",
        transport: "부모와 자식 간 AF_UNIX 스트림",
        detail: "guacd_connection_write_thread()는 TCP에서 읽은 바이트를 그 사용자용 Unix 소켓에 씁니다. 자식의 입력 스레드가 스트림에서 명령 하나를 복원합니다.",
        source: "#input-flow"
      },
      {
        title: "RDP 입력 큐에 넣는다",
        path: ["user", "rdp"],
        signal: "__guac_handle_key() → guac_rdp_user_key_handler()",
        transport: "C 핸들러 호출과 FIFO 등록",
        detail: "libguac이 문자열 인수를 정수로 읽고 guac_user에 등록된 RDP 콜백을 호출합니다. 입력 권한이 있는 사용자의 콜백은 FIFO에 이벤트를 넣고 RDP 연결 스레드를 깨웁니다.",
        source: "#input-flow"
      },
      {
        title: "원격 데스크톱에 키 입력을 보낸다",
        path: ["rdp", "server"],
        signal: "guac_rdp_handle_input_events() → FreeRDP KeyboardEvent",
        transport: "guacd → 원격 호스트 RDP 연결",
        detail: "RDP 연결 스레드가 FIFO의 입력을 꺼냅니다. guac_rdp_keyboard_update_keysym()이 keysym을 매핑한 뒤 FreeRDP가 원격 서버로 RDP 입력을 전송합니다.",
        source: "#input-flow"
      }
    ] },
    { title: "화면 갱신과 sync 회신", steps: [
      {
        title: "원격 그래픽 갱신을 받는다",
        path: ["server", "rdp"],
        signal: "RDP 그래픽 갱신 → freerdp_check_event_handles()",
        transport: "원격 호스트 → guacd RDP 연결",
        detail: "RDP 서버가 보낸 업데이트를 FreeRDP가 처리합니다. 자식 프로세스의 RDP 연결 루프가 이벤트를 조회하면 FreeRDP의 그래픽 콜백이 실행됩니다.",
        source: "#screen-flow"
      },
      {
        title: "변경 영역을 렌더러에 알린다",
        path: ["rdp", "render"],
        signal: "guac_rdp_gdi_end_paint() → notify_modified()",
        transport: "구현 내부의 픽셀 버퍼와 렌더 알림",
        detail: "GDI 콜백은 바뀐 사각형을 표시합니다. RDP 루프의 변경 알림과 프레임 경계 콜백을 받은 렌더 스레드가 화면 출력 작업을 준비합니다.",
        source: "#screen-flow"
      },
      {
        title: "그리기 명령과 프레임 경계를 만든다",
        path: ["render", "broadcast"],
        signal: "img / blob / end … → sync(timestamp)",
        transport: "libguac 그리기 명령과 방송 소켓",
        detail: "Display worker가 이미지 스트림이나 복사 등의 명령을 만듭니다. 마지막 worker가 프레임을 마치면 guac_protocol_send_sync()가 프레임 시각을 사용자 쪽으로 보냅니다.",
        source: "#screen-flow"
      },
      {
        title: "화면 명령을 Java 소켓까지 중계한다",
        path: ["broadcast", "downstream", "reader"],
        signal: "사용자 소켓 → read(fd) → guac_socket_write()",
        transport: "자식에서 AF_UNIX로 전달하고 부모에서 TCP로 전송",
        detail: "client->socket의 출력이 사용자별 Unix 소켓으로 나갑니다. 부모의 guacd_connection_io_thread()가 바이트를 읽어 Java 쪽 Guacamole TCP 소켓에 씁니다.",
        source: "#wire-boundaries"
      },
      {
        title: "명령을 묶어 WebSocket으로 보낸다",
        path: ["reader", "endpoint", "tunnel"],
        signal: "ReaderGuacamoleReader.read() → RemoteEndpoint.Basic.sendText()",
        transport: "Java TCP 입력 → WS/WSS 텍스트 메시지",
        detail: "Java 읽기 스레드는 완성된 명령을 모아 다음 읽기를 기다려야 하거나 버퍼가 8192자에 도달하면 전송합니다. WebSocket 메시지 하나에 명령 여러 개가 들어갈 수 있습니다.",
        source: "#screen-flow"
      },
      {
        title: "브라우저가 화면 작업을 실행한다",
        path: ["tunnel", "client", "display"],
        signal: "Parser.receive() → instructionHandlers → Display.flush()",
        transport: "브라우저 파싱 · 디코딩 · 렌더링",
        detail: "파서가 명령을 나누고 Client가 레이어의 그리기 작업을 예약합니다. sync 핸들러는 작업을 프레임 큐에 올립니다. 첫 sync에서는 WAITING이 CONNECTED로 바뀝니다.",
        source: "#screen-flow"
      },
      {
        title: "프레임 처리 완료를 회신한다",
        path: ["display", "client", "tunnel"],
        signal: "displaySyncComplete() → sendMessage(\"sync\", timestamp)",
        transport: "브라우저 프레임 완료 콜백",
        detail: "그리기 작업이 끝나면 Display.flush()의 완료 콜백이 실행됩니다. Client가 이전 회신과 다른 프레임 시각을 터널에 넘깁니다.",
        source: "#screen-flow"
      },
      {
        title: "같은 입력 경로로 sync를 보낸다",
        path: ["tunnel", "endpoint", "writer", "upstream"],
        signal: "sync(timestamp)",
        transport: "WS/WSS → Java writer → Guacamole TCP",
        detail: "브라우저의 회신이 일반 opcode로 웹앱 필터를 통과합니다. guacd 부모는 같은 TCP 연결의 입력에서 sync를 읽습니다.",
        source: "#input-flow"
      },
      {
        title: "guacd가 사용자별 화면 처리 지연을 갱신한다",
        path: ["upstream", "user"],
        signal: "__guac_handle_sync() → processing_lag",
        transport: "AF_UNIX 스트림 → libguac 사용자 상태",
        detail: "자식의 사용자 입력 파서가 sync를 복원합니다. libguac은 서버가 처음 보낸 프레임 시각과 회신의 도착 정보를 이용해 사용자 처리 지연을 계산합니다.",
        source: "#screen-flow"
      }
    ] }
  ]
};
