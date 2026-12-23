window.guacamoleSimulation = {
  columns: [
    { title: "브라우저", nodes: [
      { id: "tunnel", title: "WebSocketTunnel", detail: "ping · 수신 상태와 타이머" },
      { id: "client", title: "Guacamole.Client", detail: "일반 opcode 처리 · nop 예약" }
    ] },
    { title: "리버스 프록시", nodes: [
      { id: "proxy", title: "WebSocket 프록시", detail: "선택적 배포 · 양방향 중계" }
    ] },
    { title: "Java 웹앱", nodes: [
      { id: "endpoint", title: "WebSocketTunnelEndpoint", detail: "onMessage() · sendInstruction()" },
      { id: "filter", title: "GuacamoleFilter", detail: "터널 제어 메시지를 내부 처리" },
      { id: "reader", title: "GuacamoleReader", detail: "guacd 출력의 블로킹 읽기" },
      { id: "writer", title: "GuacamoleWriter", detail: "일반 명령을 guacd에 쓰기" }
    ] },
    { title: "guacd 부모", nodes: [
      { id: "bridge", title: "사용자 I/O 스레드", detail: "TCP ↔ Unix FD 중계" }
    ] },
    { title: "guacd 자식", nodes: [
      { id: "broadcast", title: "client->socket", detail: "유휴 시 방송 소켓 nop" },
      { id: "parser", title: "guac_user 입력 루프", detail: "guac_parser_read() · 입력 대기" }
    ] }
  ],
  scenarios: [
    { title: "WebSocket ping 왕복", steps: [
      {
        title: "수신과 송신 타이머를 준비한다",
        path: ["tunnel"],
        signal: "resetTimers() → PING_FREQUENCY = 500ms",
        transport: "브라우저 타이머",
        detail: "WebSocketTunnel이 메시지를 받으면 수신 제한 시간과 불안정 표시 타이머를 갱신합니다. 마지막 ping 송신 시각에서 500ms가 지나면 sendPing()을 실행하거나 남은 시간만큼 한 번 예약합니다.",
        source: "#websocket-ping"
      },
      {
        title: "빈 opcode의 확인 메시지를 보낸다",
        path: ["tunnel", "proxy", "endpoint"],
        signal: "0.,4.ping,13.1766452200000;",
        transport: "WS/WSS 텍스트 메시지",
        detail: "sendPing()이 빈 opcode와 ping, 밀리초 타임스탬프를 직렬화해 보냅니다. 예제의 프록시는 같은 메시지를 Tomcat WebSocket 엔드포인트로 중계합니다.",
        source: "#websocket-ping"
      },
      {
        title: "Java 필터가 터널 요청을 처리한다",
        path: ["endpoint", "filter"],
        signal: "onMessage() → FilteredGuacamoleWriter → filter()",
        transport: "Tomcat의 터널 내부 명령 처리",
        detail: "필터는 빈 opcode와 첫 인수 ping을 확인한 뒤 원래 타임스탬프로 응답을 만듭니다. filter()가 null을 반환하므로 guacd 소켓에는 이 명령을 쓰지 않습니다.",
        source: "#websocket-ping"
      },
      {
        title: "같은 타임스탬프로 응답한다",
        path: ["filter", "endpoint", "proxy", "tunnel"],
        signal: "sendInstruction() → sendText() → WebSocket.onmessage",
        transport: "Tomcat → 프록시 → 브라우저",
        detail: "브라우저 WebSocket은 같은 타임스탬프를 받습니다. onmessage가 먼저 수신 타이머를 갱신하고, 터널 파서가 이 빈 opcode를 내부 메시지로 소비합니다.",
        source: "#websocket-ping"
      }
    ] },
    { title: "Guacamole nop 양방향", steps: [
      {
        title: "guacd 방송 소켓의 유휴 시간을 확인한다",
        path: ["broadcast"],
        signal: "guac_socket_require_keep_alive() → guac_protocol_send_nop()",
        transport: "guacd 자식의 keepalive 스레드",
        detail: "keepalive 스레드가 약 5초마다 마지막 방송 소켓 쓰기를 확인합니다. 확인 시점에 5초를 넘겨 유휴 상태라면 3.nop; 명령을 활성 사용자 소켓에 쓰고 flush합니다.",
        source: "#guacamole-nop"
      },
      {
        title: "guacd 출력이 Java 읽기까지 도착한다",
        path: ["broadcast", "bridge", "reader"],
        signal: "3.nop;",
        transport: "사용자 Unix 소켓 → guacd 부모 → Guacamole TCP",
        detail: "부모가 사용자 소켓의 바이트를 Java 방향 TCP 소켓으로 중계합니다. Java reader의 읽기가 진행되므로 이 구간의 유휴 읽기 제한에 걸리지 않습니다.",
        source: "#guacamole-nop"
      },
      {
        title: "서버의 nop이 브라우저에 도착한다",
        path: ["reader", "endpoint", "proxy", "tunnel"],
        signal: "read() → sendText() → receive()",
        transport: "Java 소켓 읽기 → WS/WSS 텍스트",
        detail: "Java 읽기 스레드는 nop을 일반 명령으로 묶어 브라우저로 전송합니다. 브라우저의 터널 타이머도 이 메시지를 받을 때 갱신됩니다.",
        source: "#guacamole-nop"
      },
      {
        title: "브라우저가 자기 keepalive를 예약한다",
        path: ["tunnel", "client"],
        signal: "oninstruction(\"nop\") → scheduleKeepAlive()",
        transport: "브라우저 일반 명령 콜백",
        detail: "Client가 일반 opcode를 받을 때 마지막 송신 시도와 5초 기준으로 다음 nop을 예약하거나 즉시 보냅니다. 브라우저의 nop은 수신 흐름을 계기로 유지되고 양쪽에 서로 독립적인 타이머가 있습니다.",
        source: "#guacamole-nop"
      },
      {
        title: "브라우저의 nop이 웹앱 필터를 통과한다",
        path: ["client", "tunnel", "proxy", "endpoint"],
        signal: "sendKeepAlive() → sendMessage(\"nop\")",
        transport: "브라우저 → 프록시 → Tomcat WS/WSS",
        detail: "브라우저는 3.nop;를 터널에 씁니다. 웹앱 엔드포인트에서는 nop에 일반 opcode가 있으므로 guacd에 전달할 대상으로 처리합니다.",
        source: "#guacamole-nop"
      },
      {
        title: "guacd 사용자 입력 루프가 nop을 읽는다",
        path: ["endpoint", "writer", "bridge", "parser"],
        signal: "writeInstruction() → guac_parser_read() → __guac_handle_nop()",
        transport: "Guacamole TCP → 사용자 Unix 소켓",
        detail: "Java writer가 TCP에 쓰고 부모가 Unix 소켓으로 중계합니다. 자식의 입력 루프가 nop을 읽으면 대기가 끝납니다. libguac의 핸들러는 성공을 반환합니다.",
        source: "#guacamole-nop"
      }
    ] },
    { title: "guacd 읽기 타임아웃", steps: [
      {
        title: "Java가 guacd 출력을 기다린다",
        path: ["reader"],
        signal: "setSoTimeout(15000) → reader.read()",
        transport: "Java → guacd TCP 소켓의 블로킹 읽기",
        detail: "이 예제에서는 연결된 guacd 소켓에서 Java 방향 바이트가 끊깁니다. Java의 읽기는 자기 소켓의 다음 입력을 기다립니다.",
        source: "#timeout-map"
      },
      {
        title: "웹앱으로 보내는 ping은 계속 도착한다",
        path: ["tunnel", "proxy", "endpoint", "filter"],
        signal: "sendMessage(\"\", \"ping\", timestamp)",
        transport: "브라우저 → Java WebSocket 경로",
        detail: "별도 WebSocket 메시지 처리 경로는 살아 있습니다. Java 필터가 브라우저의 ping을 받고 로컬 응답을 만듭니다.",
        source: "#timeout-map"
      },
      {
        title: "WebSocket의 수신 타이머만 갱신된다",
        path: ["endpoint", "proxy", "tunnel"],
        signal: "ping 응답 → resetTimers()",
        transport: "Java → 브라우저 WebSocket 경로",
        detail: "응답이 브라우저에 도착해 터널의 수신 타이머를 갱신합니다. 동시에 Java reader는 guacd 쪽 소켓에서 계속 대기합니다.",
        source: "#timeout-map"
      },
      {
        title: "Java 읽기가 제한 시간에 도달한다",
        path: ["reader", "endpoint"],
        signal: "SocketTimeoutException → GuacamoleUpstreamTimeoutException",
        transport: "TCP 입력 부재 → Java 예외 처리",
        detail: "블로킹 읽기 동안 15초간 입력이 없으면 ReaderGuacamoleReader가 연결 쪽 타임아웃으로 변환합니다. 엔드포인트 읽기 스레드가 이 예외를 받아 세션을 닫는 경로로 들어갑니다.",
        source: "#timeout-map"
      },
      {
        title: "브라우저가 WebSocket 종료를 받는다",
        path: ["endpoint", "proxy", "tunnel"],
        signal: "closeConnection() → WebSocket.onclose",
        transport: "Tomcat → 프록시 → 브라우저 종료 통지",
        detail: "웹앱이 WebSocket 종료를 시도합니다. 이 흐름의 최초 신호는 Java의 TCP 읽기 타임아웃입니다. 브라우저의 수신 타이머가 먼저 만료되는 경우에는 브라우저가 종료를 시작합니다.",
        source: "#timeout-map"
      }
    ] }
  ]
};
