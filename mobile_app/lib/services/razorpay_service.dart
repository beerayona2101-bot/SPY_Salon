import 'dart:async';
import 'package:razorpay_flutter/razorpay_flutter.dart';

class RazorpayService {
  static Future<Map<String, dynamic>> openCheckout({
    required String keyId,
    required String orderId,
    required int amountInPaise,
    required String name,
    required String description,
    String? contact,
    String? email,
  }) {
    final completer = Completer<Map<String, dynamic>>();
    final razorpay = Razorpay();

    void cleanup() {
      razorpay.clear();
    }

    razorpay.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse response) {
      cleanup();
      if (!completer.isCompleted) {
        completer.complete({
          'success': true,
          'paymentId': response.paymentId ?? '',
          'orderId': response.orderId ?? orderId,
          'signature': response.signature ?? '',
        });
      }
    });

    razorpay.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse response) {
      cleanup();
      if (!completer.isCompleted) {
        completer.complete({
          'success': false,
          'dismissed': response.code == Razorpay.PAYMENT_CANCELLED,
          'message': response.message ?? 'Payment was cancelled or failed. Your order remains Pending.',
        });
      }
    });

    razorpay.on(Razorpay.EVENT_EXTERNAL_WALLET, (ExternalWalletResponse response) {
      cleanup();
      if (!completer.isCompleted) {
        completer.complete({
          'success': false,
          'message': 'External wallet selected (${response.walletName ?? ''}). Awaiting confirmation.',
        });
      }
    });

    final options = {
      'key': keyId,
      'amount': amountInPaise,
      'order_id': orderId,
      'name': name,
      'description': description,
      'prefill': {
        if (contact != null && contact.isNotEmpty) 'contact': contact,
        if (email != null && email.isNotEmpty) 'email': email,
      },
    };

    try {
      razorpay.open(options);
    } catch (e) {
      cleanup();
      if (!completer.isCompleted) {
        completer.complete({
          'success': false,
          'message': 'Unable to open payment checkout: $e',
        });
      }
    }

    return completer.future;
  }
}
