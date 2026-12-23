window.guacamoleDirectorySimulation = {
  columns: [
    {
      title: "브라우저",
      nodes: [
        { id: "browser", title: "Guacamole 웹 클라이언트", detail: "WebSocket 쿼리 · REST 요청" }
      ]
    },
    {
      title: "Tomcat · 웹앱",
      nodes: [
        { id: "tunnel", title: "TunnelRequestService", detail: "createTunnel() · createConnectedTunnel()" },
        { id: "rest", title: "DirectoryResource", detail: "getObjects() · getObjectResource()" },
        { id: "session", title: "GuacamoleSession", detail: "getUserContext(dataSource)" },
        { id: "type", title: "TunnelRequestType", detail: "getConnectable(context, id)" }
      ]
    },
    {
      title: "JDBC 확장",
      nodes: [
        { id: "context", title: "ModeledUserContext", detail: "getConnectionDirectory()" },
        { id: "directory", title: "ConnectionDirectory", detail: "get() · getIdentifiers() · update()" },
        { id: "service", title: "ConnectionService", detail: "retrieveObject() · connect() · updateObject()" },
        { id: "object", title: "ModeledConnection", detail: "init(user, model) · connect(info, tokens)" },
        { id: "tunnel-service", title: "GuacamoleTunnelService", detail: "getGuacamoleTunnel()" }
      ]
    },
    {
      title: "백엔드",
      nodes: [
        { id: "database", title: "MySQL", detail: "접속 설정 · 사용자와 그룹의 권한" },
        { id: "guacd", title: "guacd", detail: "TCP 기본 4822 · Guacamole 핸드셰이크" }
      ]
    }
  ],
  scenarios: [
    {
      title: "저장 연결 42를 찾아 터널 열기",
      steps: [
        {
          title: "접속 요청과 로그인 세션 해석",
          path: ["browser", "tunnel", "session"],
          signal: "token=… · GUAC_DATA_SOURCE=mysql · GUAC_TYPE=c · GUAC_ID=42",
          transport: "브라우저 → WebSocket 엔드포인트 → JVM 메모리의 세션 조회",
          detail: "업그레이드 뒤 onOpen()이 TunnelRequestService.createTunnel()을 호출합니다. 서비스는 AuthenticationService.getGuacamoleSession(authToken)으로 로그인 세션을 찾습니다.",
          source: "#lookup-flow"
        },
        {
          title: "mysql 제공자의 사용자 컨텍스트 선택",
          path: ["session", "context"],
          signal: 'GuacamoleSession.getUserContext("mysql")',
          transport: "웹앱 JVM 안의 세션 객체와 인증 확장",
          detail: "세션은 UserContext 목록에서 제공자 식별자가 mysql인 컨텍스트를 반환합니다. JDBC의 ModeledUserContext는 각 디렉터리에 현재 사용자를 연결해 두었습니다.",
          source: "#context-scope"
        },
        {
          title: "c 유형을 저장 연결 디렉터리로 연결",
          path: ["tunnel", "type", "context", "directory"],
          signal: 'CONNECTION.getConnectable(context, "42") → getConnectionDirectory().get("42")',
          transport: "웹앱 JVM 안의 Java 인터페이스 호출",
          detail: "TunnelRequestType의 분기가 접속 유형에 맞는 디렉터리를 고릅니다. 여기서는 저장 연결을 담은 Directory<Connection>에 ID 42를 넘깁니다.",
          source: "#directory-types"
        },
        {
          title: "현재 사용자로 JDBC 조회 실행",
          path: ["directory", "service", "database"],
          signal: 'retrieveObject(currentUser, "42") → retrieveObjects() → selectReadable(...)',
          transport: "Java 메서드 호출 → MyBatis와 JDBC를 통한 DB 조회",
          detail: "일반 사용자라면 상위 ModeledDirectoryObjectService가 ID 유효성을 확인하고 사용자와 유효 그룹의 READ 권한이 적용된 조회를 실행합니다.",
          source: "#jdbc-directory"
        },
        {
          title: "DB 모델을 접속 객체로 구성",
          path: ["database", "service", "object"],
          signal: "ConnectionModel → getObjectInstance(currentUser, model) → init(currentUser, model)",
          transport: "DB 결과 → 웹앱 JVM 안의 도메인 객체",
          detail: "ConnectionService가 Guice의 connectionProvider에서 ModeledConnection을 얻고 현재 사용자와 조회한 모델을 연결합니다. 이렇게 만들어진 객체는 Connection 인터페이스로 반환됩니다.",
          source: "#jdbc-directory"
        },
        {
          title: "터널 서비스가 반환된 객체에 접속 요청",
          path: ["tunnel", "object", "service"],
          signal: "Connectable.connect(info, tokens) → ConnectionService.connect(currentUser, this, info, tokens)",
          transport: "웹앱 JVM 안의 Java 인터페이스 호출",
          detail: "조회에 성공하면 TunnelRequestService가 반환된 객체의 connect()를 호출합니다. ModeledConnection은 자신과 현재 사용자를 ConnectionService에 넘깁니다.",
          source: "#lookup-flow"
        },
        {
          title: "접속 권한 확인 후 guacd 연결",
          path: ["service", "tunnel-service", "guacd"],
          signal: "hasObjectPermission(user, id, READ) → getGuacamoleTunnel()",
          transport: "웹앱의 Java 호출 → guacd로 향하는 별도 TCP 연결",
          detail: "ConnectionService는 접속 시점에 READ 권한을 다시 확인합니다. 통과한 요청은 GuacamoleTunnelService에서 접속 설정을 준비한 뒤 guacd TCP 연결과 핸드셰이크로 이어집니다.",
          source: "#lookup-flow"
        }
      ]
    },
    {
      title: "일반 사용자의 연결 조회 결과가 비어 있음",
      steps: [
        {
          title: "유효한 사용자 세션에서 ID 42 조회",
          path: ["browser", "tunnel", "session", "context"],
          signal: 'createTunnel() → getUserContext("mysql")',
          transport: "WebSocket 연결 수락 뒤 웹앱 JVM에서 처리",
          detail: "브라우저는 저장 연결 42를 요청하고 로그인 세션도 유효합니다. 웹앱은 해당 사용자의 mysql 컨텍스트에서 조회를 시작합니다.",
          source: "#context-scope"
        },
        {
          title: "READ 조건을 포함하여 조회",
          path: ["context", "directory", "service", "database"],
          signal: 'getConnectionDirectory().get("42") → retrieveObject() → selectReadable(...)',
          transport: "JDBC 확장의 Java 호출 → DB SQL 실행",
          detail: "조회는 요청 ID와 사용자 또는 그룹에 부여된 READ 권한을 함께 검사합니다. 이 시나리오에서는 연결 레코드가 없거나 현재 사용자의 READ 권한이 없어 결과가 비어 있습니다.",
          source: "#jdbc-directory"
        },
        {
          title: "빈 조회 결과를 null로 반환",
          path: ["database", "service", "directory", "tunnel"],
          signal: '빈 결과 → retrieveObject()가 null 반환 → RESOURCE_NOT_FOUND',
          transport: "JDBC 응답 → Java 객체 조회 경로",
          detail: "JDBC retrieveObject()는 반환할 모델이 없으면 null을 돌려줍니다. TunnelRequestService는 접속 대상 없음 예외로 처리하며 이 경로에서는 connect()가 호출되지 않습니다.",
          source: "#access-and-mutations"
        },
        {
          title: "WebSocket 종료로 실패 확인",
          path: ["tunnel", "browser"],
          signal: "GuacamoleResourceNotFoundException → WebSocket close",
          transport: "웹앱 엔드포인트 → 브라우저의 WebSocket Close 프레임",
          detail: "업그레이드에 성공한 뒤에도 접속 대상 조회에 실패할 수 있습니다. 이 경우 웹앱이 터널을 만들기 전에 WebSocket을 닫으므로 guacd 소켓은 열리지 않습니다.",
          source: "#observe-directory"
        }
      ]
    },
    {
      title: "접속 목록 조회와 저장 설정 수정",
      steps: [
        {
          title: "REST에서 연결 디렉터리 선택",
          path: ["browser", "session", "context", "rest"],
          signal: "GET /api/session/data/mysql/connections",
          transport: "브라우저의 HTTP REST 요청 → 동일 세션의 mysql 컨텍스트",
          detail: "REST 라우팅은 토큰으로 로그인 세션을 찾은 뒤 dataSource 경로에 맞는 컨텍스트를 고릅니다. UserContextResource가 이 컨텍스트의 ConnectionDirectory를 연결 관리 API에 넘깁니다.",
          source: "#context-scope"
        },
        {
          title: "접근 가능한 ID 목록 조회",
          path: ["rest", "directory", "service", "database"],
          signal: "DirectoryResource.getObjects() → getIdentifiers() → selectReadableIdentifiers(...)",
          transport: "웹앱 JVM 안의 호출 → JDBC",
          detail: "JDBC의 일반 사용자 경로는 읽을 수 있는 ID를 반환합니다. REST API는 요청에 permission 조건이 있으면 응답에 포함할 ID를 추가로 좁힐 수 있습니다.",
          source: "#access-and-mutations"
        },
        {
          title: "객체들을 조회해 REST 응답으로 변환",
          path: ["database", "service", "directory", "rest", "browser"],
          signal: "getAll(identifiers) → translator.toExternalObject() → ID별 JSON",
          transport: "DB 결과 → 웹앱 객체 → HTTP 응답",
          detail: "DirectoryResource는 목록의 ID들을 getAll()로 넘겨 조회하고, 반환된 객체들을 APIConnection 표현으로 변환해 ID를 키로 갖는 맵을 돌려줍니다.",
          source: "#directory-contract"
        },
        {
          title: "수정할 객체에 요청 값 적용",
          path: ["browser", "rest", "directory", "object"],
          signal: 'PUT /api/session/data/mysql/connections/42 → get("42") → applyExternalChanges()',
          transport: "JSON HTTP 요청 → JVM 안에서 객체 변경",
          detail: "REST는 URL의 ID로 기존 객체를 조회하고 수정 요청 값을 적용합니다. 이후 DirectoryObjectResource.updateObject()가 이 객체를 directory.update()에 전달합니다.",
          source: "#access-and-mutations"
        },
        {
          title: "UPDATE 권한 확인 뒤 DB에 저장",
          path: ["rest", "directory", "service", "database"],
          signal: "Directory.update(object) → ConnectionService.updateObject() → beforeUpdate() → mapper.update()",
          transport: "트랜잭션이 적용된 JDBC 디렉터리 작업",
          detail: "JDBC 구현은 UPDATE 권한과 데이터 조건을 확인한 후 DB에 저장합니다. 같은 디렉터리를 사용하더라도 관리 API의 저장 작업과 원격 접속의 connect()는 각자의 호출 경로를 가집니다.",
          source: "#access-and-mutations"
        }
      ]
    }
  ]
};
