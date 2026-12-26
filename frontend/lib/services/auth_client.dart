import 'package:http/http.dart' as http;

import 'session.dart';

/// Sends the login token with every request, and returns to the login screen
/// when the server says that token is no longer valid.
class AuthClient extends http.BaseClient {
  AuthClient([http.Client? inner]) : _inner = inner ?? http.Client();

  final http.Client _inner;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final token = Session.token;
    if (token != null) request.headers['Authorization'] = 'Bearer $token';

    final response = await _inner.send(request);

    // Ignore late replies to a token that has since been replaced
    if (response.statusCode == 401 && token != null && token == Session.token) {
      await Session.logout();
    }
    return response;
  }
}
