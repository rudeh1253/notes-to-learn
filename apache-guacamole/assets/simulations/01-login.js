window.guacamoleSimulation = {
  columns: [
    {
      title: "브라우저",
      nodes: [
        { id: "login-form", title: "로그인 폼", detail: "$scope.login()" },
        { id: "browser-auth", title: "authenticationService", detail: "authenticate() · getCurrentToken()" },
        { id: "managed-client", title: "ManagedClient", detail: "connect() · getConnectString()" },
        { id: "client", title: "Guacamole.Client", detail: "connect(connectString)" }
      ]
    },
    {
      title: "리버스 프록시",
      nodes: [
        { id: "proxy", title: "HTTPS 프록시", detail: "TLS 종료 · HTTP 업스트림" }
      ]
    },
    {
      title: "Tomcat 웹앱",
      nodes: [
        { id: "token-rest", title: "TokenRESTService", detail: "createToken() · Jersey" },
        { id: "server-auth", title: "AuthenticationService", detail: "authenticate() · getUserContexts()" },
        { id: "sessions", title: "TokenSessionMap", detail: "authToken → GuacamoleSession" }
      ]
    },
    {
      title: "인증 확장",
      nodes: [
        { id: "provider", title: "AuthenticationProvider", detail: "authenticateUser() · getUserContext()" }
      ]
    }
  ],
  scenarios: [
    {
      title: "로그인 성공 후 저장 연결 선택",
      steps: [
        {
          title: "로그인 인자 구성",
          path: ["login-form", "browser-auth"],
          signal: "$scope.login() → authenticate(parameters)",
          transport: "브라우저 안의 JavaScript 호출",
          detail: "로그인 디렉티브가 URL의 인증 파라미터와 폼을 합칩니다. 같은 이름이 있으면 폼 값이 우선합니다.",
          source: "#login-flow"
        },
        {
          title: "토큰 발급 요청",
          path: ["browser-auth", "proxy", "token-rest"],
          signal: "POST /guacamole/api/tokens",
          transport: "외부 HTTPS → 프록시 → Tomcat HTTP",
          detail: "requestService가 폼 인코딩한 본문을 전송합니다. 예시 배포의 프록시가 TLS를 종료하고 별도 HTTP 업스트림으로 보냅니다. Jersey가 POST를 TokenRESTService.createToken()에 매핑합니다.",
          source: "#login-flow"
        },
        {
          title: "인증 제공자 호출",
          path: ["token-rest", "server-auth", "provider"],
          signal: "createToken() → authenticate(credentials, token) → authenticateUser()",
          transport: "웹앱 JVM 안의 호출 · 인증 저장소 접근 가능",
          detail: "REST 리소스가 요청과 폼 값을 Credentials에 담습니다. 서비스는 제공자의 updateCredentials()를 거친 뒤 신규 로그인에서 authenticateUser()를 순회합니다.",
          source: "#login-flow"
        },
        {
          title: "사용자와 데이터 소스 확인",
          path: ["provider", "server-auth"],
          signal: "AuthenticatedUser · DecoratedUserContext",
          transport: "웹앱 JVM 안의 객체 반환",
          detail: "인증에 성공한 제공자가 AuthenticatedUser를 반환합니다. 서비스는 등록된 각 제공자의 getUserContext() 결과를 DecorationService로 감싸 모읍니다. 데이터 소스마다 노출되는 객체 범위가 이때 정해집니다.",
          source: "#session-scope"
        },
        {
          title: "토큰과 서버 세션 연결",
          path: ["server-auth", "sessions"],
          signal: "authTokenGenerator.getToken() → put(authToken, GuacamoleSession)",
          transport: "웹앱 인스턴스의 메모리",
          detail: "신규 토큰이 사용자와 데이터 소스별 컨텍스트를 담은 세션의 키가 됩니다. 이 매핑은 해당 웹앱 인스턴스의 세션 맵에 들어갑니다.",
          source: "#session-scope"
        },
        {
          title: "브라우저에 인증 결과 반환",
          path: ["sessions", "token-rest", "proxy", "browser-auth"],
          signal: "APIAuthenticationResult → JSON { authToken, username, dataSource, availableDataSources }",
          transport: "Tomcat HTTP 응답 → 프록시 → 외부 HTTPS",
          detail: "REST 리소스가 생성된 세션의 정보를 응답 객체로 바꾸고 Jersey가 JSON으로 씁니다. 브라우저는 AuthenticationResult를 캐시하고, 익명 사용자가 아니면 토큰을 로컬 스토리지에 저장합니다.",
          source: "#session-scope"
        },
        {
          title: "선택한 접속 객체 해석",
          path: ["managed-client"],
          signal: "ManagedClient.connect() → ClientIdentifier.fromString(id)",
          transport: "브라우저 안의 객체와 URL 상태",
          detail: "표시 영역 크기가 준비되면 ManagedClient.connect()가 실행됩니다. URL에서 온 연결 식별자를 데이터 소스, 디렉터리 종류, 객체 ID로 복원합니다.",
          source: "#connect-string"
        },
        {
          title: "터널 쿼리 조립",
          path: ["managed-client", "browser-auth"],
          signal: "getCurrentToken() → token · GUAC_DATA_SOURCE · GUAC_TYPE · GUAC_ID",
          transport: "브라우저 메모리 · 토큰 캐시 조회",
          detail: "getConnectString()이 캐시된 로그인 토큰을 읽고 접속 식별자와 화면 크기, DPI, 시간대, 미디어 지원 목록을 URL 인코딩합니다. 이미지 지원 형식은 비동기로 확인합니다.",
          source: "#connect-string"
        },
        {
          title: "완성된 요청을 터널에 넘김",
          path: ["managed-client", "client"],
          signal: "client.connect(connectString) → tunnel.connect(data)",
          transport: "JavaScript에서 전송 계층으로 인계",
          detail: "이미지 지원 형식까지 들어간 접속 문자열을 Guacamole.Client에 전달합니다. 지원 브라우저에서는 ChainedTunnel의 첫 후보인 WebSocketTunnel이 연결을 시작합니다.",
          source: "#connect-string"
        }
      ]
    },
    {
      title: "제공자가 로그인 정보 거절",
      steps: [
        {
          title: "로그인 제출",
          path: ["login-form", "browser-auth"],
          signal: "authenticate(parameters)",
          transport: "브라우저 안의 JavaScript 호출",
          detail: "신규 로그인 폼의 입력값으로 토큰 발급 요청을 준비합니다.",
          source: "#login-flow"
        },
        {
          title: "인증 요청을 웹앱에 전달",
          path: ["browser-auth", "proxy", "token-rest"],
          signal: "POST /guacamole/api/tokens",
          transport: "외부 HTTPS → 프록시 → Tomcat HTTP",
          detail: "Jersey가 폼 파라미터를 REST 리소스에 넘깁니다. 인증은 요청이 웹앱에 도착한 다음 실행됩니다.",
          source: "#login-flow"
        },
        {
          title: "인증 확장에서 입력을 거절",
          path: ["token-rest", "server-auth", "provider"],
          signal: "authenticateUser(credentials)",
          transport: "웹앱 JVM 안의 인증 확장 호출",
          detail: "이 예에서는 제공자가 잘못된 로그인 정보를 보고하고 이후 제공자도 인증에 성공하지 못합니다.",
          source: "#login-flow"
        },
        {
          title: "인증 실패를 REST 계층에 반환",
          path: ["provider", "server-auth", "token-rest"],
          signal: "GuacamoleInvalidCredentialsException → AuthenticationFailureEvent",
          transport: "웹앱 JVM 안의 예외 경로",
          detail: "서비스는 실패 이벤트를 전달한 뒤 인증 예외를 다시 던집니다. 신규 세션을 맵에 기록하는 성공 분기에는 도달하지 않습니다.",
          source: "#login-flow"
        },
        {
          title: "로그인 화면에 오류 응답",
          path: ["token-rest", "proxy", "browser-auth", "login-form"],
          signal: "RESTExceptionMapper → JSON APIError → authenticationFailed",
          transport: "HTTP 오류 응답과 브라우저 Promise 거절",
          detail: "웹앱이 예외를 JSON 오류 응답으로 매핑합니다. 브라우저의 인증 요청이 실패하면서 로그인 화면이 오류를 처리합니다.",
          source: "#observe-login"
        }
      ]
    }
  ]
};
