window.guacamoleSimulation = {
  columns: [
    {
      title: "브라우저",
      nodes: [
        { id: "client", title: "Guacamole.Client", detail: "connect(data)" },
        { id: "socket", title: "WebSocketTunnel", detail: "WebSocket · Parser" }
      ]
    },
    {
      title: "리버스 프록시",
      nodes: [
        { id: "proxy", title: "업그레이드 프록시", detail: "외부 443 · HTTP 업스트림" }
      ]
    },
    {
      title: "Tomcat · JSR-356",
      nodes: [
        { id: "container", title: "ServerContainer", detail: "/websocket-tunnel · guacamole" },
        { id: "configurator", title: "Configurator", detail: "modifyHandshake()" },
        { id: "endpoint", title: "WebSocket 엔드포인트", detail: "onOpen() · Session" }
      ]
    },
    {
      title: "웹앱 서비스",
      nodes: [
        { id: "request-service", title: "TunnelRequestService", detail: "createTunnel() · 요청 검증" },
        { id: "session", title: "세션과 UserContext", detail: "TokenSessionMap · 제공자별 디렉터리" }
      ]
    },
    {
      title: "JDBC 접속 확장",
      nodes: [
        { id: "connection", title: "ModeledConnection", detail: "ConnectionService.connect() · READ" },
        { id: "tunnel-service", title: "GuacamoleTunnelService", detail: "getGuacamoleTunnel()" }
      ]
    }
  ],
  scenarios: [
    {
      title: "업그레이드와 JDBC 연결 성공",
      steps: [
        {
          title: "브라우저 WebSocket 생성",
          path: ["client", "socket"],
          signal: 'ChainedTunnel.connect(data) → new WebSocket(url, "guacamole")',
          transport: "브라우저 안의 JavaScript 호출",
          detail: "ChainedTunnel이 첫 후보 WebSocketTunnel을 선택합니다. 터널이 수신 Parser를 마련하고 접속 문자열을 websocket-tunnel URL의 쿼리에 붙입니다.",
          source: "#upgrade-sequence"
        },
        {
          title: "공개 주소로 업그레이드 요청",
          path: ["socket", "proxy", "container"],
          signal: "GET /guacamole/websocket-tunnel · Upgrade: websocket",
          transport: "외부 WSS의 TLS → 프록시 → Tomcat HTTP/1.1",
          detail: "브라우저 요청이 프록시에서 TLS 복호화되고 별도 HTTP 업스트림으로 전달됩니다. 프록시는 업스트림에 Upgrade와 Connection을 설정하고, Tomcat은 등록된 경로와 guacamole 서브프로토콜을 확인합니다.",
          source: "#upgrade-sequence"
        },
        {
          title: "쿼리와 서비스 참조 보존",
          path: ["container", "configurator"],
          signal: "modifyHandshake(config, request, response)",
          transport: "컨테이너 안의 JSR-356 콜백",
          detail: "Configurator가 HTTP 파라미터 맵을 읽을 WebSocketTunnelRequest와 Guice가 제공한 TunnelRequestService를 config.getUserProperties()에 담습니다.",
          source: "#endpoint"
        },
        {
          title: "브라우저에 101 전달",
          path: ["container", "proxy", "socket"],
          signal: "101 Switching Protocols · Sec-WebSocket-Protocol: guacamole",
          transport: "HTTP 응답 이후 두 구간에서 WebSocket 메시지 중계",
          detail: "Tomcat이 업그레이드를 수락하고 프록시가 응답을 전달합니다. 브라우저 onopen은 타이머를 갱신하며 Guacamole 명령의 수신을 기다립니다.",
          source: "#upgrade-sequence"
        },
        {
          title: "onOpen에서 터널 생성 요청",
          path: ["container", "endpoint", "request-service"],
          signal: "onOpen(session, config) → createTunnel(request)",
          transport: "컨테이너 콜백에서 웹앱 서비스로 호출",
          detail: "엔드포인트가 Session의 송신 참조와 핸드셰이크 때 담은 요청을 꺼냅니다. TunnelRequestService는 접속 대상, 세션 토큰, 화면과 미디어 정보를 해석합니다.",
          source: "#endpoint"
        },
        {
          title: "로그인 세션과 연결 디렉터리 조회",
          path: ["request-service", "session"],
          signal: "getGuacamoleSession(authToken) → getUserContext(dataSource) → Directory.get(id)",
          transport: "웹앱 메모리 · 제공자 객체 조회",
          detail: "웹앱이 세션 토큰으로 사용자를 찾고 요청한 데이터 소스에서 해당 ID를 조회합니다. 이 예의 GUAC_TYPE=c는 저장 연결 디렉터리를 선택합니다.",
          source: "#connectable"
        },
        {
          title: "저장 연결 객체가 접속을 위임",
          path: ["request-service", "connection", "tunnel-service"],
          signal: "Connectable.connect(info, tokens) → ConnectionService.connect() → getGuacamoleTunnel()",
          transport: "웹앱 JVM 안의 JDBC 확장 호출",
          detail: "ModeledConnection이 현재 사용자와 자신을 JDBC ConnectionService에 넘깁니다. 대상 연결의 READ 권한이 확인되면 터널 서비스가 guacd로 접속을 시작합니다.",
          source: "#connectable"
        },
        {
          title: "연결된 터널을 엔드포인트에 연결",
          path: ["tunnel-service", "request-service", "endpoint"],
          signal: "GuacamoleTunnel → createAssociatedTunnel() → UserTunnel",
          transport: "guacd 협상 완료 후 웹앱 JVM 안의 반환",
          detail: "TCP 연결과 guacd 협상이 끝나면 서비스가 접속 이벤트를 발행하고 UserTunnel을 세션에 등록합니다. onOpen은 반환된 터널을 보관하고 메시지 처리기와 읽기 스레드를 시작합니다.",
          source: "#endpoint"
        },
        {
          title: "터널 UUID가 브라우저에 도착",
          path: ["endpoint", "container", "proxy", "socket"],
          signal: 'sendInstruction() → 내부 명령 ["", tunnelUUID]',
          transport: "웹앱 → 프록시 → 브라우저의 WebSocket 텍스트",
          detail: "읽기 스레드가 첫 명령으로 Java 터널 UUID를 보냅니다. 브라우저의 Parser가 이를 읽으면 정상 성공 경로에서 Guacamole 터널이 OPEN으로 전환됩니다.",
          source: "#observe-upgrade"
        }
      ]
    },
    {
      title: "101 성공 후 세션 토큰 조회 실패",
      steps: [
        {
          title: "이전 세션 토큰으로 업그레이드 요청",
          path: ["socket", "proxy", "container"],
          signal: "GET /guacamole/websocket-tunnel?token=…",
          transport: "외부 WSS의 TLS → 프록시 → Tomcat HTTP/1.1",
          detail: "이 예에서는 요청 쿼리에 토큰 값이 있지만 현재 웹앱 인스턴스에 대응하는 로그인 세션이 없습니다.",
          source: "#upgrade-sequence"
        },
        {
          title: "업그레이드용 요청 정보 보존",
          path: ["container", "configurator"],
          signal: "modifyHandshake() → WebSocketTunnelRequest",
          transport: "컨테이너 안의 JSR-356 콜백",
          detail: "Configurator는 HTTP 쿼리를 나중에 읽을 래퍼를 준비합니다. 세션 토큰으로 사용자를 찾는 작업은 터널 생성 중에 실행됩니다.",
          source: "#endpoint"
        },
        {
          title: "WebSocket 업그레이드는 성립",
          path: ["container", "proxy", "socket"],
          signal: "101 Switching Protocols",
          transport: "HTTP 업그레이드 응답",
          detail: "등록된 경로와 서브프로토콜 조건이 맞아 브라우저가 101 응답을 받습니다. Guacamole 터널 UUID는 아직 도착하지 않은 상태입니다.",
          source: "#upgrade-sequence"
        },
        {
          title: "웹앱에서 세션 조회 실패",
          path: ["endpoint", "request-service", "session"],
          signal: "getGuacamoleSession(authToken) → GuacamoleUnauthorizedException",
          transport: "웹앱 메모리 조회와 Java 예외",
          detail: "TokenSessionMap에 해당 키가 없어서 AuthenticationService가 예외를 던집니다. 조회는 연결 디렉터리와 JDBC 접속 호출에 도달하기 전에 중단됩니다.",
          source: "#connectable"
        },
        {
          title: "엔드포인트가 WebSocket 닫기",
          path: ["endpoint", "container", "proxy", "socket"],
          signal: "Close 1008 · reason \"769\" (CLIENT_UNAUTHORIZED)",
          transport: "웹앱 → 프록시 → 브라우저의 WebSocket 종료 프레임",
          detail: "onOpen이 예외의 상태를 CloseReason으로 바꿉니다. 상태 0x0301은 종료 사유에 십진수 문자열로 들어갑니다. 이 경로에서는 메시지 처리기가 등록되기 전에 종료됩니다.",
          source: "#observe-upgrade"
        }
      ]
    }
  ]
};
